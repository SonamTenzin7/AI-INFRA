/**
 * Transient thermal model (EDUCATIONAL — lumped capacitance, not CFD, not OEM-certified).
 *
 * Per TCS loop (one per row) the state is:
 *   T_S   supply coolant node      C_S·dT_S/dt = C·(T_hx,out − T_S)
 *   T_R   return coolant node      C_R·dT_R/dt = C·(T_S − T_R) + Q_liquid
 *   T_g   GPU case node, one per server type in the row (all GPUs of that type behave alike)
 *                                  C_g·dT_g/dt = P_gpu − (T_g − T_fluid)/R_th(V̇_plate)
 *   V̇     loop flow, relaxing towards the pump/system operating point (spin-up/down τ)
 *   valve FWS control valve, PI controller holding T_S at the setpoint
 * where C = ṁ·cp of the TCS flow (kW/K) and the HX uses the same ε-NTU model as Stage 3.
 *
 * Integrated with explicit Euler at a fixed 50 ms step. The fastest time constant
 * (GPU node ≈ C_g·R_th ≈ 10 s) is much longer than the step, so it is stable.
 * Starting from the Stage 3 steady state, the model stays there (see tests).
 */
import { SYSTEMS } from '../data/hardware'
import { RACKS } from '../data/layout'
import { FLUIDS, lpmToMass } from './coolant'
import { ASSUME, cduDesign, computeCooling, hxDutyKw, operatingPoint, serverLiquidKw, type CoolingParams } from './cooling'
import { isServer } from './rack'

export const DYN = {
  stepS: 0.05,
  /** coolant inventory per row loop (pipes, manifolds, servers, CDU), litres */
  loopVolumeL: 400,
  supplyFraction: 0.45,
  returnFraction: 0.55,
  /** GPU package + cold plate heat capacity per GPU, J/K */
  gpuHeatCapJK: 600,
  /** upper bound on plate resistance with stagnant coolant, K/W */
  rthMaxKW: 0.5,
  pumpTauS: 1.5,
  /** time for the controller to detect a duty-pump trip and start the standby pump */
  failoverDelayS: 5,
  valveKp: 0.12, // per K
  valveKi: 0.02, // per K·s
  valveRatePerS: 0.25, // actuator stroke rate (fraction/s)
  throttleGainPerK: 0.08,
  throttleMin: 0.2,
  throttleTauS: 1,
  shutdownPowerFrac: 0.03,
  /** CPU package + cold plate heat capacity per CPU, J/K */
  cpuHeatCapJK: 400,
  /** CPU cold-plate resistance at the reference flow, K/W */
  cpuRthKW: 0.05,
  cpuRefLpm: 1.0,
  /** CDU expansion tank working volume, L (part of the loop inventory) */
  tankL: 60,
  tankStartLevel: 0.7,
  tankLowLevel: 0.3,
  /** low-low level: CDU stops its pumps to protect them from running dry */
  tankTripLevel: 0.1,
  /** water on the leak-detection rope under the rack needed to alarm, L */
  leakDetectL: 0.5,
}

const WATER = FLUIDS.water
type ServerType = 'hgx-b200' | 'hgx-b300'

export interface GpuGroup {
  type: ServerType
  servers: number
  gpus: number
  /** nominal per-GPU power at 100 % IT load, W */
  nominalW: number
  /** non-GPU liquid heat per server at 100 % load (CPUs, NVSwitch, VRMs…), W */
  otherW: number
  caseC: number
  throttle: number
  shutdown: boolean
  /** per-GPU power actually dissipated, W */
  powerW: number
  plateLpm: number
  /** both power feeds dead (set by the electrical model) */
  unpowered: boolean
  /** GPU power limited by the PSUs on a single feed */
  capped: boolean
  cpus: number
  /** nominal per-CPU power at 100 % load, W */
  cpuW: number
  cpuC: number
  cpuPlateLpm: number
}

/** What the electrical model supplies to one row (see power.ts). */
export interface RowSupply {
  /** CDU pump A / B have power */
  pumps: [boolean, boolean]
  /** live A/B feeds reaching the racks (0–2) */
  feeds: number
  /** per-GPU power limit by server type, W (Infinity = none) */
  capW: Partial<Record<ServerType, number>>
}

export interface PumpDyn {
  available: boolean
  running: boolean
}

export interface RowDyn {
  key: string
  pod: number
  row: 'A' | 'B'
  tS: number
  tR: number
  flowLpm: number
  pumps: [PumpDyn, PumpDyn]
  failoverTimer: number | null
  valve: number
  integ: number
  qLiquidKw: number
  qHxKw: number
  fwsOutC: number
  /** row liquid heat at 100 % IT load, kW (fixed flow-balancing basis) */
  liquidKw100: number
  groups: GpuGroup[]
  /** coolant inventory in the loop, L */
  inventoryL: number
  /** coolant lost through a leak so far, L */
  leakedL: number
  leakRackId: string | null
  leakDetected: boolean
  /** CDU stopped its pumps on low-low expansion-tank level */
  lowLevelTrip: boolean
}

/** Expansion-tank level, 0–1. */
export function tankLevel(r: Pick<RowDyn, 'inventoryL'>) {
  return Math.min(1, Math.max(0, (r.inventoryL - (DYN.loopVolumeL - DYN.tankL)) / DYN.tankL))
}

function cpuRth(plateLpm: number) {
  if (plateLpm <= 1e-6) return DYN.rthMaxKW
  return Math.min(DYN.cpuRthKW * Math.pow(plateLpm / DYN.cpuRefLpm, -0.8), DYN.rthMaxKW)
}

export interface SimEvent {
  t: number
  level: 'info' | 'warning' | 'critical'
  msg: string
}

export interface SimState {
  t: number
  rows: RowDyn[]
  events: SimEvent[]
}

function capacities(p: CoolingParams) {
  const fl = FLUIDS[p.fluidId]
  const cp = fl.cp / 1000 // kJ/(kg·K)
  const massKg = (DYN.loopVolumeL / 1000) * fl.rho
  return { fl, cS: massKg * DYN.supplyFraction * cp, cR: massKg * DYN.returnFraction * cp }
}

function rthFor(plateLpm: number) {
  if (plateLpm <= 1e-6) return DYN.rthMaxKW
  return Math.min(ASSUME.plateRthKW * Math.pow(plateLpm / ASSUME.plateRefLpm, -0.8), DYN.rthMaxKW)
}

/** Initialise every node at the Stage 3 steady state for these parameters. */
export function initSim(p: CoolingParams): SimState {
  const steady = computeCooling(p)
  const { fwsMaxLpm } = cduDesign(p)
  const rows: RowDyn[] = steady.rows.map((r) => {
    const racks = RACKS.filter((k) => k.pod === r.pod && k.row === r.row)
    const groups: GpuGroup[] = []
    for (const type of ['hgx-b200', 'hgx-b300'] as const) {
      const servers = racks.reduce((n, k) => n + k.items.filter((i) => i.type === type).length, 0)
      if (!servers) continue
      const sys = SYSTEMS[type]
      const nominalW = sys.gpuTdpW.w
      groups.push({
        type,
        servers,
        gpus: servers * sys.gpus,
        nominalW,
        otherW: serverLiquidKw(type, 100) * 1000 - sys.gpus * nominalW,
        caseC: 0,
        throttle: 1,
        shutdown: false,
        powerW: (nominalW * p.itLoadPct) / 100,
        plateLpm: 0,
        unpowered: false,
        capped: false,
        cpus: sys.cpus,
        cpuW: sys.cpuTdpW.w,
        cpuC: 0,
        cpuPlateLpm: 0,
      })
    }
    const liquidKw100 = racks.reduce(
      (s, k) => s + k.items.reduce((a, i) => a + (isServer(i.type) ? serverLiquidKw(i.type, 100) : 0), 0),
      0,
    )
    const flowing = r.flowLpm > 0
    const row: RowDyn = {
      key: r.key,
      pod: r.pod,
      row: r.row,
      tS: flowing ? r.tSupply : p.fwsSupplyC + 5,
      tR: flowing ? r.tReturn : p.fwsSupplyC + 5,
      flowLpm: r.flowLpm,
      pumps: [
        { available: r.pumps[0].available, running: r.pumps[0].running },
        { available: r.pumps[1].available, running: r.pumps[1].running },
      ],
      failoverTimer: null,
      valve: flowing ? r.fws.flowLpm / fwsMaxLpm : 0,
      integ: flowing ? r.fws.flowLpm / fwsMaxLpm : 0,
      qLiquidKw: r.loadKw,
      qHxKw: r.loadKw,
      fwsOutC: r.fws.tOut,
      liquidKw100,
      groups,
      inventoryL: DYN.loopVolumeL - (1 - DYN.tankStartLevel) * DYN.tankL,
      leakedL: 0,
      leakRackId: null,
      leakDetected: false,
      lowLevelTrip: false,
    }
    // GPU case temperatures at equilibrium
    for (const g of row.groups) {
      g.plateLpm = row.flowLpm * (g.nominalW / 1000 / liquidKw100)
      g.caseC = (row.tS + row.tR) / 2 + g.powerW * rthFor(g.plateLpm)
      g.cpuPlateLpm = row.flowLpm * (g.cpuW / 1000 / liquidKw100)
      g.cpuC = (row.tS + row.tR) / 2 + ((g.cpuW * p.itLoadPct) / 100) * cpuRth(g.cpuPlateLpm)
    }
    return row
  })
  return { t: 0, rows, events: [{ t: 0, level: 'info', msg: 'Simulation started from steady state' }] }
}

function log(s: SimState, level: SimEvent['level'], msg: string) {
  s.events.push({ t: s.t, level, msg })
  if (s.events.length > 200) s.events.splice(0, s.events.length - 200)
}

/** Advance the simulation by `dt` seconds (mutates `s`). */
export function stepSim(s: SimState, p: CoolingParams, dt = DYN.stepS, supply?: Record<string, RowSupply>) {
  const { fl, cS, cR } = capacities(p)
  const { designLpm, fwsMaxLpm, uaKwK } = cduDesign(p)
  const load = p.itLoadPct / 100
  const speed = p.pumpSpeedPct / 100

  for (const r of s.rows) {
    const tag = `Row ${r.key}`
    const sup = supply?.[r.key]
    /* ── coolant inventory: leak, detection rope, expansion tank level ── */
    const leakHere = p.leakRackId && racksOfRow(r.key).includes(p.leakRackId) ? p.leakRackId : null
    if (leakHere !== r.leakRackId) {
      r.leakRackId = leakHere
      if (!leakHere && r.leakedL > 0) log(s, 'info', `${tag}: leak isolated`)
    }
    if (leakHere && r.inventoryL > 0) {
      const dV = Math.min(r.inventoryL, (p.leakLpm / 60) * dt)
      r.inventoryL -= dV
      r.leakedL += dV
    }
    if (!r.leakDetected && r.leakedL >= DYN.leakDetectL) {
      r.leakDetected = true
      log(s, 'critical', `${tag}: LEAK DETECTED by the rope sensor under rack ${leakHere?.slice(3) ?? '?'}`)
    }
    const lvl = tankLevel(r)
    if (!r.lowLevelTrip && lvl <= DYN.tankTripLevel) {
      r.lowLevelTrip = true
      log(s, 'critical', `${tag}: CDU expansion tank low-low level. Pumps stopped to protect them`)
    }
    /* ── pumps: availability (mechanical + electrical), duty/standby failover ── */
    const [A, B] = r.pumps
    r.pumps.forEach((pump, i) => {
      const powered = sup ? sup.pumps[i] : true
      const avail = p.pumpAvail[i] && powered && !r.lowLevelTrip
      if (pump.available !== avail) {
        pump.available = avail
        const n = i === 0 ? 'A' : 'B'
        log(s, avail ? 'info' : 'warning', `${tag}: pump ${n} ${avail ? 'restored' : r.lowLevelTrip ? 'stopped (low tank level)' : !powered ? 'lost power' : 'tripped'}`)
      }
    })
    if (!A.available) A.running = false
    if (!B.available) B.running = false
    if (A.available && !A.running) A.running = true // duty pump runs whenever available
    const wantB = B.available && (p.runBoth || !A.available)
    if (!wantB) {
      if (B.running && A.running) B.running = false
      r.failoverTimer = null
    } else if (!B.running) {
      if (p.runBoth && A.available) B.running = true // manual start
      else if (r.failoverTimer === null) r.failoverTimer = DYN.failoverDelayS
    }
    if (r.failoverTimer !== null) {
      r.failoverTimer -= dt
      if (r.failoverTimer <= 0) {
        r.failoverTimer = null
        if (B.available && !B.running) {
          B.running = true
          log(s, 'info', `${tag}: standby pump B started`)
        }
      }
    }
    const n = (A.running ? 1 : 0) + (B.running ? 1 : 0)
    const target = operatingPoint(designLpm, n, speed).flowLpm
    const wasFlowing = r.flowLpm > 1
    r.flowLpm += (target - r.flowLpm) * Math.min(1, dt / DYN.pumpTauS)
    if (r.flowLpm < 0.01 && target === 0) r.flowLpm = 0
    if (wasFlowing && r.flowLpm <= 1) log(s, 'critical', `${tag}: TCS flow lost`)
    if (!wasFlowing && r.flowLpm > 1) log(s, 'info', `${tag}: TCS flow restored`)

    const cT = (lpmToMass(r.flowLpm, fl.rho) * fl.cp) / 1000 // kW/K
    const tFluid = (r.tS + r.tR) / 2

    /* ── GPUs ── */
    let qLiquid = 0
    for (const g of r.groups) {
      const name = `${tag} ${g.type === 'hgx-b200' ? 'B200' : 'B300'} GPUs`
      g.plateLpm = r.flowLpm * (g.nominalW / 1000 / r.liquidKw100)
      const demand = g.nominalW * load
      // electrical supply: both feeds lost → servers off (latched like a thermal shutdown)
      const unpowered = sup ? sup.feeds === 0 : false
      if (unpowered && !g.unpowered) {
        g.shutdown = true
        log(s, 'critical', `${name}: servers lost both power feeds. Jobs lost`)
      }
      if (!unpowered && g.unpowered) log(s, 'info', `${name}: power restored. Servers need a reset`)
      g.unpowered = unpowered
      const cap = sup?.capW[g.type] ?? Infinity
      const capped = !g.shutdown && cap < demand * g.throttle - 0.5
      if (capped !== g.capped) {
        g.capped = capped
        log(s, capped ? 'warning' : 'info', capped ? `${name}: one power feed. GPU power capped at ${cap.toFixed(0)} W` : `${name}: power cap released`)
      }
      g.powerW = g.unpowered ? 0 : g.shutdown ? g.nominalW * DYN.shutdownPowerFrac : Math.min(demand * g.throttle, cap)
      const qToFluidW = (g.caseC - tFluid) / rthFor(g.plateLpm)
      g.caseC += ((g.powerW - qToFluidW) / DYN.gpuHeatCapJK) * dt
      // clock throttling (proportional) and protective shutdown (latched until reset)
      const tgt = g.caseC > p.gpuThrottleC ? Math.max(DYN.throttleMin, 1 - DYN.throttleGainPerK * (g.caseC - p.gpuThrottleC)) : 1
      const wasThrottled = g.throttle < 0.98
      g.throttle += (tgt - g.throttle) * Math.min(1, dt / DYN.throttleTauS)
      if (!wasThrottled && g.throttle < 0.98 && !g.shutdown) log(s, 'warning', `${name}: thermal throttling at ${g.caseC.toFixed(1)} °C`)
      if (wasThrottled && g.throttle >= 0.98 && !g.shutdown) log(s, 'info', `${name}: clocks restored`)
      if (!g.shutdown && g.caseC >= p.gpuShutdownC) {
        g.shutdown = true
        log(s, 'critical', `${name}: thermal shutdown at ${g.caseC.toFixed(1)} °C. Jobs lost; GPUs need a reset`)
      }
      qLiquid += (g.gpus * qToFluidW) / 1000
      // CPUs: own lumped node on their cold plates
      g.cpuPlateLpm = r.flowLpm * (g.cpuW / 1000 / r.liquidKw100)
      const cpuP = g.unpowered ? 0 : g.cpuW * load
      const qCpuW = (g.cpuC - tFluid) / cpuRth(g.cpuPlateLpm)
      g.cpuC += ((cpuP - qCpuW) / DYN.cpuHeatCapJK) * dt
      qLiquid += (g.servers * g.cpus * qCpuW) / 1000
      if (!g.unpowered) qLiquid += (g.servers * (g.otherW - g.cpus * g.cpuW) * load) / 1000
    }
    r.qLiquidKw = qLiquid

    /* ── CDU heat exchanger + FWS control valve (PI) ── */
    const err = r.tS - p.tcsSupplySetC
    const raw = DYN.valveKp * err + r.integ
    const cmd = Math.min(1, Math.max(0, raw))
    if (raw === cmd || (raw > 1 && err < 0) || (raw < 0 && err > 0)) r.integ += DYN.valveKi * err * dt // anti-windup
    r.integ = Math.min(1.2, Math.max(-0.2, r.integ))
    const maxStep = DYN.valveRatePerS * dt
    r.valve += Math.max(-maxStep, Math.min(maxStep, cmd - r.valve))
    const cF = (lpmToMass(r.valve * fwsMaxLpm, WATER.rho) * WATER.cp) / 1000
    const q = cT > 0 && cF > 0 ? hxDutyKw(uaKwK, cT, cF, r.tR, p.fwsSupplyC).q : 0
    r.qHxKw = q
    r.fwsOutC = cF > 0 ? p.fwsSupplyC + q / cF : p.fwsSupplyC
    const tHxOut = cT > 0 ? r.tR - q / cT : r.tR

    /* ── coolant nodes ── */
    const dS = (cT * (tHxOut - r.tS)) / cS
    const dR = (cT * (r.tS - r.tR) + qLiquid) / cR
    r.tS += dS * dt
    r.tR += dR * dt
  }
  s.t += dt
}

const ROW_RACKS: Record<string, string[]> = {}
function racksOfRow(key: string) {
  return (ROW_RACKS[key] ??= RACKS.filter((k) => `${k.pod}${k.row}` === key).map((k) => k.id))
}

/** Operator: refill the loop to its normal level and clear leak / low-level latches. */
export function refillLoops(s: SimState) {
  for (const r of s.rows) {
    const was = r.leakedL > 0 || r.lowLevelTrip
    r.inventoryL = DYN.loopVolumeL - (1 - DYN.tankStartLevel) * DYN.tankL
    r.leakedL = 0
    r.leakDetected = false
    r.lowLevelTrip = false
    if (was) log(s, 'info', `Row ${r.key}: loop topped up, leak alarms reset`)
  }
}

/** Clear latched GPU shutdowns (operator reset). */
export function resetGpus(s: SimState) {
  for (const r of s.rows)
    for (const g of r.groups)
      if (g.shutdown && !g.unpowered) {
        g.shutdown = false
        g.capped = false
        g.throttle = 1
        log(s, 'info', `Row ${r.key} ${g.type === 'hgx-b200' ? 'B200' : 'B300'} GPUs: reset by operator`)
      }
}
