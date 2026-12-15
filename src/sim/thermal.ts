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
import { RACKS, RACK_BY_ID, layoutEpoch } from '../data/layout'
import { FLUIDS, lpmToMass } from './coolant'
import { ASSUME, cduDesign, computeCooling, hxDutyKw, operatingPoint, serverLiquidKw, type CoolingParams } from './cooling'
import { isServer } from './rack'
import { FAULT_ASSUME, NO_FAULTS, rackFlowFactor, strainerKMult, switchPod, switchLabel, serverLabel, type CduFaultMode, type FaultParams } from './faults'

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

/**
 * Facility water plant (EDUCATIONAL ASSUMPTIONS): dry coolers for free cooling plus trim chillers.
 * Lumped FWS supply node: C·dT/dt = Q_in − Q_rejected; the plant controller holds the FWS setpoint
 * while dry coolers (UA·(T_return − T_outdoor)) plus available chiller capacity allow.
 */
export const PLANT = {
  /** buffer tank + pipework water volume, m³ */
  bufferM3: 15,
  /** chiller coefficient of performance (cooling kW per electrical kW) */
  chillerCop: 5,
  /** controller time constant for pulling the FWS back to setpoint, s */
  ctrlTauS: 60,
}

/** Workload model: one synchronous training job per pod (EDUCATIONAL ASSUMPTIONS). */
export const JOB = {
  /** GPU power while waiting in collectives, fraction of TDP */
  stallPowerFrac: 0.15,
  /** reload from checkpoint and re-form the job after the cause clears, s */
  restartS: 30,
}

export interface GpuGroup {
  type: ServerType
  /** rack this group of servers sits in */
  rackId: string
  /** server item ids in the group; a fault on one server splits it into its own group */
  items: string[]
  /** the rack's main group (carries any extra, unplanned servers) */
  main: boolean
  /** unplanned servers added to this rack (fault 10) */
  extra: number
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
  /** no live PSU (set by the electrical model) */
  unpowered: boolean
  /** GPU power limited by the PSUs left on line */
  capped: boolean
  /** waiting in a stalled job */
  stalled: boolean
  /** cold-plate thermal-resistance multiplier (fault 4) */
  rthMult: number
  /** failed PSUs (fault 8) */
  psuFailed: number
  cpus: number
  /** nominal per-CPU power at 100 % load, W */
  cpuW: number
  cpuC: number
  cpuPlateLpm: number
}

/** What the electrical model supplies to one row (see power.ts). Arrays are aligned with `row.groups`. */
export interface RowSupply {
  /** CDU pump A / B have power */
  pumps: [boolean, boolean]
  /** live A/B busway feeds reaching the racks (0–2) */
  feeds: number
  /** per-group per-GPU power limit, W (Infinity = none) */
  capW: number[]
  /** per-group: no PSU on line */
  unpowered: boolean[]
  /** per-group: PSUs on line per server */
  psuOnline: number[]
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
  /** valve position the controller asks for */
  valveCmd: number
  integ: number
  qLiquidKw: number
  qHxKw: number
  fwsOutC: number
  /** FWS supply temperature reaching this CDU */
  fwsInC: number
  /** row liquid heat at 100 % IT load, kW (flow-balancing basis) */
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
  /** system-resistance multiplier (blocked strainer) */
  kMult: number
  /** HX UA multiplier (fouling) */
  uaMult: number
  cduFault: CduFaultMode | null
}

export type JobStateName = 'running' | 'stalled' | 'restarting'
export interface JobDyn {
  pod: number
  state: JobStateName
  timer: number
  reason: string | null
}

export interface PlantDyn {
  tSup: number
  tRet: number
  flowLpm: number
  qInKw: number
  qFreeKw: number
  qFreeMaxKw: number
  qChKw: number
  chAvail: number
  /** installed chillers */
  chTotal: number
  /** fraction of the plant with power (each LV side feeds half) */
  powerFrac: number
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
  plant: PlantDyn
  jobs: JobDyn[]
  /** switches currently down (fault 9) */
  netDown: string[]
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

/** Liquid heat of one server of this group at 100 % load, W. */
const heat100 = (g: GpuGroup) => (g.gpus / Math.max(1, g.servers)) * g.nominalW + g.otherW
const gpusPer = (t: ServerType) => SYSTEMS[t].gpus
const TYPE_LABEL = { 'hgx-b200': 'B200', 'hgx-b300': 'B300' } as const

/** Short human label of a group: "rack A03" or "server A03 U7". */
export function groupLabel(g: GpuGroup) {
  if (!g.main && g.items.length === 1) return `server ${serverLabel(g.items[0]).replace(/ \(pod \d\)$/, '')}`
  return `rack ${RACK_BY_ID.get(g.rackId)?.label ?? g.rackId}`
}

/** The group a server item belongs to. */
export function groupOf(r: Pick<RowDyn, 'groups'>, itemId: string) {
  return r.groups.find((g) => g.items.includes(itemId))
}

/** Initialise every node at the Stage 3 steady state for these parameters. */
export function initSim(p: CoolingParams): SimState {
  const steady = computeCooling(p)
  const { fwsMaxLpm } = cduDesign(p)
  const rows: RowDyn[] = steady.rows.map((r) => {
    const racks = RACKS.filter((k) => k.pod === r.pod && k.row === r.row)
    const groups: GpuGroup[] = []
    for (const rack of racks)
      for (const type of ['hgx-b200', 'hgx-b300'] as const) {
        const items = rack.items.filter((i) => i.type === type).map((i) => i.id)
        if (!items.length) continue
        const sys = SYSTEMS[type]
        const nominalW = sys.gpuTdpW.w
        groups.push({
          type,
          rackId: rack.id,
          items,
          main: !groups.some((g) => g.rackId === rack.id),
          extra: 0,
          servers: items.length,
          gpus: items.length * sys.gpus,
          nominalW,
          otherW: serverLiquidKw(type, 100) * 1000 - sys.gpus * nominalW,
          caseC: 0,
          throttle: 1,
          shutdown: false,
          powerW: (nominalW * p.itLoadPct) / 100,
          plateLpm: 0,
          unpowered: false,
          capped: false,
          stalled: false,
          rthMult: 1,
          psuFailed: 0,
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
      valveCmd: flowing ? r.fws.flowLpm / fwsMaxLpm : 0,
      integ: flowing ? r.fws.flowLpm / fwsMaxLpm : 0,
      qLiquidKw: r.loadKw,
      qHxKw: r.loadKw,
      fwsOutC: r.fws.tOut,
      fwsInC: p.fwsSupplyC,
      liquidKw100,
      groups,
      inventoryL: DYN.loopVolumeL - (1 - DYN.tankStartLevel) * DYN.tankL,
      leakedL: 0,
      leakRackId: null,
      leakDetected: false,
      lowLevelTrip: false,
      kMult: 1,
      uaMult: 1,
      cduFault: null,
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
  const fwsFlow = steady.totals.fwsFlowLpm
  const plant: PlantDyn = {
    tSup: p.fwsSupplyC,
    tRet: steady.totals.fwsReturnC,
    flowLpm: fwsFlow,
    qInKw: steady.totals.liquidKw,
    qFreeKw: 0,
    qFreeMaxKw: 0,
    qChKw: 0,
    chAvail: p.chillers,
    chTotal: p.chillers,
    powerFrac: 1,
  }
  plantSplit(plant, p, 0)
  return {
    t: 0,
    rows,
    events: [{ t: 0, level: 'info', msg: 'Simulation started from steady state' }],
    plant,
    jobs: [1, 2].map((pod) => ({ pod, state: 'running' as const, timer: 0, reason: null })),
    netDown: [],
  }
}

function log(s: SimState, level: SimEvent['level'], msg: string) {
  s.events.push({ t: s.t, level, msg })
  if (s.events.length > 200) s.events.splice(0, s.events.length - 200)
}

/* ───────── fault bookkeeping ───────── */

/** Split one server out of its rack group so a server-level fault affects only it. */
function isolate(r: RowDyn, itemId: string) {
  const g = groupOf(r, itemId)
  if (!g || g.items.length <= 1) return
  g.items = g.items.filter((x) => x !== itemId)
  const one: GpuGroup = { ...g, items: [itemId], main: false, extra: 0 }
  r.groups.push(one)
  resize(g)
  resize(one)
}

function resize(g: GpuGroup) {
  g.servers = g.items.length + g.extra
  g.gpus = g.servers * gpusPer(g.type)
}

/**
 * Apply the fault parameters to the simulation structure: split out faulted servers, set
 * per-group multipliers, extra servers, CDU fault modes and switch states. Idempotent.
 */
export function syncFaults(s: SimState, f: FaultParams = NO_FAULTS) {
  const serverFaults = [...Object.keys(f.gpuHot).filter((k) => f.gpuHot[k] > 1), ...Object.keys(f.psuFailed).filter((k) => f.psuFailed[k] > 0)]
  for (const r of s.rows) {
    for (const id of serverFaults) if (groupOf(r, id)) isolate(r, id)
    for (const g of r.groups) {
      const solo = !g.main && g.items.length === 1 ? g.items[0] : null
      g.rthMult = solo ? Math.max(1, f.gpuHot[solo] ?? 1) : 1
      g.psuFailed = solo ? Math.min(4, Math.max(0, f.psuFailed[solo] ?? 0)) : 0
      const extra = g.main ? Math.max(0, Math.round(f.extraServers[g.rackId] ?? 0)) : 0
      if (extra !== g.extra) {
        log(s, extra > g.extra ? 'warning' : 'info', `Rack ${RACK_BY_ID.get(g.rackId)?.label}: ${extra > g.extra ? `${extra - g.extra} unplanned ${TYPE_LABEL[g.type]} server(s) installed in U35–U42` : 'unplanned servers removed'}`)
        g.extra = extra
        resize(g)
      }
    }
    const mode = f.cdu[r.key] ?? null
    if (mode !== r.cduFault) {
      const cdu = `CDU-P${r.pod}${r.row}`
      if (mode === 'valve') log(s, 'critical', `${cdu}: FWS control valve actuator failed CLOSED`)
      else if (mode === 'fouling') log(s, 'warning', `${cdu}: heat-exchanger fouling (UA down to ${(FAULT_ASSUME.foulingUaFrac * 100).toFixed(0)} %)`)
      else if (mode === 'trip') log(s, 'critical', `${cdu}: controller fault. Unit stopped (pumps off, valve closed)`)
      else log(s, 'info', `${cdu}: fault cleared`)
      r.cduFault = mode
    }
    r.uaMult = mode === 'fouling' ? FAULT_ASSUME.foulingUaFrac : 1
    r.kMult = strainerKMult(f.blockCdu[r.key] ?? 0, ASSUME.dpSplit.cdu)
  }
  const avail = Math.max(0, s.plant.chTotal - Math.round(f.chillersFailed))
  if (avail !== s.plant.chAvail) {
    log(s, avail < s.plant.chAvail ? 'warning' : 'info', avail < s.plant.chAvail ? `Facility plant: chiller failure, ${avail} of ${s.plant.chTotal} chillers available` : `Facility plant: ${avail} of ${s.plant.chTotal} chillers available`)
    s.plant.chAvail = avail
  }
  const down = [...f.switchDown].sort()
  for (const id of down) if (!s.netDown.includes(id)) log(s, 'critical', `Network: ${switchLabel(id)} DOWN`)
  for (const id of s.netDown) if (!down.includes(id)) log(s, 'info', `Network: ${switchLabel(id)} back up`)
  s.netDown = down
}

/** Split of the plant's heat rejection between dry coolers and chillers for the current state. */
function plantSplit(pl: PlantDyn, p: CoolingParams, cPlant: number) {
  const free = p.dryUaKwK * Math.max(0, pl.tRet - p.ambientC) * pl.powerFrac
  const chCap = pl.chAvail * p.chillerKw * pl.powerFrac
  // what the controller wants to reject to hold (or return to) the FWS setpoint
  const want = Math.max(0, pl.qInKw + (cPlant * (pl.tSup - p.fwsSupplyC)) / PLANT.ctrlTauS)
  pl.qFreeMaxKw = free
  pl.qFreeKw = Math.min(free, want)
  pl.qChKw = Math.min(chCap, Math.max(0, want - pl.qFreeKw))
}

/* ───────── step ───────── */

/** Advance the simulation by `dt` seconds (mutates `s`). */
export function stepSim(s: SimState, p: CoolingParams, dt = DYN.stepS, supply?: Record<string, RowSupply>, f: FaultParams = NO_FAULTS) {
  syncFaults(s, f)
  const { fl, cS, cR } = capacities(p)
  const { designLpm, fwsMaxLpm, uaKwK } = cduDesign(p)
  const load = p.itLoadPct / 100
  const speed = p.pumpSpeedPct / 100

  /* ── workload: one synchronous job per pod ── */
  for (const job of s.jobs) {
    const net = s.netDown.filter((id) => switchPod(id) === job.pod)
    const lost = s.rows.filter((r) => r.pod === job.pod).flatMap((r) => r.groups.filter((g) => g.shutdown || g.unpowered).map((g) => `${groupLabel(g)}`))
    const reason = net.length ? `${switchLabel(net[0])} down` : lost.length ? `GPUs lost (${lost.slice(0, 3).join(', ')}${lost.length > 3 ? '…' : ''})` : null
    if (reason && job.state !== 'stalled') {
      job.state = 'stalled'
      log(s, 'critical', `Pod ${job.pod} training job STALLED: ${reason}. All its GPUs wait in collectives`)
    } else if (!reason && job.state === 'stalled') {
      job.state = 'restarting'
      job.timer = JOB.restartS
      log(s, 'info', `Pod ${job.pod} job restarting from the last checkpoint (${JOB.restartS} s)`)
    } else if (job.state === 'restarting') {
      job.timer -= dt
      if (job.timer <= 0) {
        job.state = 'running'
        log(s, 'info', `Pod ${job.pod} training job running again`)
      }
    }
    job.reason = reason
  }

  /* ── facility water plant (supply temperature seen by every CDU this step) ── */
  const tFws = s.plant.tSup

  for (const r of s.rows) {
    const tag = `Row ${r.key}`
    const sup = supply?.[r.key]
    const job = s.jobs.find((j) => j.pod === r.pod)!
    const activity = job.state === 'running' ? 1 : JOB.stallPowerFrac
    r.fwsInC = tFws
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
    /* ── pumps: availability (mechanical + electrical + CDU), duty/standby failover ── */
    const [A, B] = r.pumps
    const trip = f.pumpTrip[r.key] ?? [false, false]
    r.pumps.forEach((pump, i) => {
      const powered = sup ? sup.pumps[i] : true
      const avail = p.pumpAvail[i] && !trip[i] && powered && !r.lowLevelTrip && r.cduFault !== 'trip'
      if (pump.available !== avail) {
        pump.available = avail
        const n = i === 0 ? 'A' : 'B'
        const why = r.lowLevelTrip ? 'stopped (low tank level)' : r.cduFault === 'trip' ? 'stopped (CDU controller fault)' : !powered ? 'lost power' : 'tripped'
        log(s, avail ? 'info' : 'warning', `${tag}: pump ${n} ${avail ? 'restored' : why}`)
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
    const target = operatingPoint(designLpm, n, speed, r.kMult).flowLpm
    const wasFlowing = r.flowLpm > 1
    r.flowLpm += (target - r.flowLpm) * Math.min(1, dt / DYN.pumpTauS)
    if (r.flowLpm < 0.01 && target === 0) r.flowLpm = 0
    if (wasFlowing && r.flowLpm <= 1) log(s, 'critical', `${tag}: TCS flow lost`)
    if (!wasFlowing && r.flowLpm > 1) log(s, 'info', `${tag}: TCS flow restored`)

    const cT = (lpmToMass(r.flowLpm, fl.rho) * fl.cp) / 1000 // kW/K
    const tFluid = (r.tS + r.tR) / 2

    /* ── flow split: balanced by heat, minus any rack branch restriction (fault 3) ── */
    let wTot = 0
    for (const g of r.groups) wTot += g.servers * heat100(g) * rackFlowFactor(f.blockRack[g.rackId] ?? 0)
    r.liquidKw100 = r.groups.reduce((a, g) => a + g.servers * heat100(g), 0) / 1000

    /* ── GPUs and CPUs ── */
    let qLiquid = 0
    const note: Record<string, string[]> = {}
    const add = (k: string, g: GpuGroup) => (note[`${k}|${g.type}`] ??= []).push(groupLabel(g))
    r.groups.forEach((g, gi) => {
      const ff = rackFlowFactor(f.blockRack[g.rackId] ?? 0)
      g.plateLpm = wTot > 0 ? (r.flowLpm * g.nominalW * ff) / wTot : 0
      g.stalled = activity < 1
      const demand = g.nominalW * load * activity
      // electrical supply: no live PSU → servers off (latched like a thermal shutdown)
      const unpowered = sup ? (sup.unpowered[gi] ?? sup.feeds === 0) : false
      if (unpowered && !g.unpowered) {
        g.shutdown = true
        add('unpowered', g)
      }
      if (!unpowered && g.unpowered) add('repowered', g)
      g.unpowered = unpowered
      const cap = sup?.capW[gi] ?? Infinity
      const capped = !g.shutdown && cap < demand * g.throttle - 0.5
      if (capped !== g.capped) {
        g.capped = capped
        add(capped ? `capped@${cap.toFixed(0)}` : 'uncapped', g)
      }
      g.powerW = g.unpowered ? 0 : g.shutdown ? g.nominalW * DYN.shutdownPowerFrac : Math.min(demand * g.throttle, cap)
      const rth = Math.min(DYN.rthMaxKW, rthFor(g.plateLpm) * g.rthMult)
      const qToFluidW = (g.caseC - tFluid) / rth
      g.caseC += ((g.powerW - qToFluidW) / DYN.gpuHeatCapJK) * dt
      // clock throttling (proportional) and protective shutdown (latched until reset)
      const tgt = g.caseC > p.gpuThrottleC ? Math.max(DYN.throttleMin, 1 - DYN.throttleGainPerK * (g.caseC - p.gpuThrottleC)) : 1
      const wasThrottled = g.throttle < 0.98
      g.throttle += (tgt - g.throttle) * Math.min(1, dt / DYN.throttleTauS)
      if (!wasThrottled && g.throttle < 0.98 && !g.shutdown) add('throttle', g)
      if (wasThrottled && g.throttle >= 0.98 && !g.shutdown) add('clocks', g)
      if (!g.shutdown && g.caseC >= p.gpuShutdownC) {
        g.shutdown = true
        add('shutdown', g)
      }
      qLiquid += (g.gpus * qToFluidW) / 1000
      // CPUs: own lumped node on their cold plates
      g.cpuPlateLpm = wTot > 0 ? (r.flowLpm * g.cpuW * ff) / wTot : 0
      const cpuP = g.unpowered ? 0 : g.cpuW * load
      const qCpuW = (g.cpuC - tFluid) / cpuRth(g.cpuPlateLpm)
      g.cpuC += ((cpuP - qCpuW) / DYN.cpuHeatCapJK) * dt
      qLiquid += (g.servers * g.cpus * qCpuW) / 1000
      if (!g.unpowered) qLiquid += (g.servers * (g.otherW - g.cpus * g.cpuW) * load) / 1000
    })
    r.qLiquidKw = qLiquid
    // one log line per kind of change per row, not one per rack
    for (const [k, who] of Object.entries(note)) {
      const [kind, type] = k.split('|') as [string, ServerType]
      const name = `${tag} ${TYPE_LABEL[type]}`
      const list = who.length > 3 ? `${who.length} groups (${who.slice(0, 2).join(', ')}…)` : who.join(', ')
      if (kind === 'unpowered') log(s, 'critical', `${name}: ${list} lost all power. Jobs lost`)
      else if (kind === 'repowered') log(s, 'info', `${name}: power restored to ${list}. Servers need a reset`)
      else if (kind === 'uncapped') log(s, 'info', `${name}: power cap released on ${list}`)
      else if (kind.startsWith('capped@')) log(s, 'warning', `${name}: ${list} GPU power capped at ${kind.slice(7)} W by the PSUs on line`)
      else if (kind === 'throttle') log(s, 'warning', `${name}: thermal throttling on ${list}`)
      else if (kind === 'clocks') log(s, 'info', `${name}: clocks restored on ${list}`)
      else if (kind === 'shutdown') log(s, 'critical', `${name}: thermal shutdown of ${list}. GPUs need a reset`)
    }

    /* ── CDU heat exchanger + FWS control valve (PI) ── */
    const err = r.tS - p.tcsSupplySetC
    const raw = DYN.valveKp * err + r.integ
    const cmd = Math.min(1, Math.max(0, raw))
    if (raw === cmd || (raw > 1 && err < 0) || (raw < 0 && err > 0)) r.integ += DYN.valveKi * err * dt // anti-windup
    r.integ = Math.min(1.2, Math.max(-0.2, r.integ))
    r.valveCmd = r.cduFault === 'trip' ? 0 : cmd
    const actual = r.cduFault === 'valve' || r.cduFault === 'trip' ? 0 : cmd
    const maxStep = DYN.valveRatePerS * dt
    r.valve += Math.max(-maxStep, Math.min(maxStep, actual - r.valve))
    const cF = (lpmToMass(r.valve * fwsMaxLpm, WATER.rho) * WATER.cp) / 1000
    const q = cT > 0 && cF > 0 ? hxDutyKw(uaKwK * r.uaMult, cT, cF, r.tR, tFws).q : 0
    r.qHxKw = q
    r.fwsOutC = cF > 0 ? tFws + q / cF : tFws
    const tHxOut = cT > 0 ? r.tR - q / cT : r.tR

    /* ── coolant nodes ── */
    const dS = (cT * (tHxOut - r.tS)) / cS
    const dR = (cT * (r.tS - r.tR) + qLiquid) / cR
    r.tS += dS * dt
    r.tR += dR * dt
  }

  /* ── facility water plant node ── */
  const pl = s.plant
  const fws = s.rows.map((r) => r.valve * fwsMaxLpm)
  pl.flowLpm = fws.reduce((a, b) => a + b, 0)
  pl.qInKw = s.rows.reduce((a, r) => a + r.qHxKw, 0)
  pl.tRet = pl.flowLpm > 0 ? s.rows.reduce((a, r, i) => a + fws[i] * r.fwsOutC, 0) / pl.flowLpm : pl.tSup
  const cPlant = PLANT.bufferM3 * WATER.rho * (WATER.cp / 1000) // kJ/K
  plantSplit(pl, p, cPlant)
  pl.tSup += ((pl.qInKw - pl.qFreeKw - pl.qChKw) / cPlant) * dt
  s.t += dt
}

let ROW_RACKS: Record<string, string[]> = {}
let rowRacksEpoch = -1
function racksOfRow(key: string) {
  if (rowRacksEpoch !== layoutEpoch()) {
    ROW_RACKS = {}
    rowRacksEpoch = layoutEpoch()
  }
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
  for (const r of s.rows) {
    const who: string[] = []
    for (const g of r.groups)
      if (g.shutdown && !g.unpowered) {
        g.shutdown = false
        g.capped = false
        g.throttle = 1
        who.push(groupLabel(g))
      }
    if (who.length) log(s, 'info', `Row ${r.key}: GPUs reset by operator (${who.length > 3 ? `${who.length} groups` : who.join(', ')})`)
  }
}
