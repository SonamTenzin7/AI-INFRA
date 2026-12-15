/**
 * Steady-state direct-liquid-cooling model (EDUCATIONAL — not an OEM-certified calculation).
 *
 * One technology cooling system (TCS) loop per row, served by one in-row CDU:
 *
 *   CDU pump → TCS supply header → rack drops/manifolds → server QDs → cold plates
 *        ↑                                                                   ↓
 *   CDU plate heat exchanger ← TCS return header ← rack return manifolds ←───┘
 *        ↕ (facility water system, FWS, flow set by the CDU control valve)
 *
 * Physics used
 *  - Energy balance         Q = ṁ·cp·ΔT
 *  - Pump vs system curve   Δp_pump = H0·s² − a·(V̇/n)²,  Δp_sys = k·V̇²  → operating point
 *  - Affinity laws          flow ∝ speed, head ∝ speed², shaft power = V̇·Δp/η
 *  - Heat exchanger         counter-flow ε-NTU, UA calibrated at the CDU rating point
 *  - Cold plate             T_case = T_fluid,mean + P·R_th, R_th ∝ V̇^-0.8
 *
 * Simplifications (stated in the UI): steady state only; no elevation head; flow is
 * balanced in proportion to heat (perfect balancing valves); fluid properties constant;
 * FWS supply temperature held by the facility plant.
 */
import { SYSTEMS } from '../data/hardware'
import { RACKS, type RackDef, type RackItem } from '../data/layout'
import { FLUIDS, lpmToMass, type Fluid } from './coolant'
import { isServer, rackBudget } from './rack'

/* ───────── assumptions (all surfaced in the UI) ───────── */
export const ASSUME = {
  designDeltaTK: 10, // CDU rating ΔT on both sides
  ratedApproachK: 3, // TCS supply − FWS supply at rated duty
  designDpBar: 2.0, // TCS system pressure drop at design flow
  shutoffHeadBar: 4.0, // pump head at zero flow, 100 % speed
  singlePumpFlowAtFull: 1.2, // one pump at 100 % speed delivers 1.2 × design flow
  staticPressureBar: 1.5, // expansion-tank pre-charge at pump suction (gauge)
  pumpEfficiency: 0.65,
  pumpMaxRpm: 3600,
  plateRthKW: 0.02, // GPU cold-plate case-to-coolant resistance at reference flow
  plateRefLpm: 2.0,
  /** fraction of system Δp lost in each part of the loop (sums to 1) */
  dpSplit: { cdu: 0.25, supplyPipe: 0.1, rackIn: 0.1, server: 0.45, rackOut: 0.05, returnPipe: 0.05 },
  /** pipe inside diameters, m */
  pipeId: { header: 0.128, drop: 0.0525, hose: 0.019, plate: 0.008, cdu: 0.1, fwsBranch: 0.128, fwsMain: 0.2 },
}

const WATER = FLUIDS.water

export interface CoolingParams {
  fluidId: Fluid['id']
  itLoadPct: number
  tcsSupplySetC: number
  fwsSupplyC: number
  pumpSpeedPct: number
  pumpAvail: [boolean, boolean]
  runBoth: boolean
  cduCapacityKw: number
  /** GPU case temperature where clocks start to be reduced (educational assumption) */
  gpuThrottleC: number
  /** GPU case temperature that triggers a protective shutdown (educational assumption) */
  gpuShutdownC: number
  /** rack with a coolant leak (fault injection), or null */
  leakRackId: string | null
  /** leak rate, L/min */
  leakLpm: number
  /** outdoor dry-bulb temperature seen by the dry coolers, °C */
  ambientC: number
  /** facility heat-rejection plant (sized in the design studio): dry-cooler bank UA at full fan speed, kW/K */
  dryUaKwK: number
  /** installed trim chillers and the cooling capacity of each, kW */
  chillers: number
  chillerKw: number
}

export const DEFAULT_COOLING: CoolingParams = {
  gpuThrottleC: 85,
  gpuShutdownC: 95,
  fluidId: 'pg25',
  itLoadPct: 100,
  tcsSupplySetC: 30,
  fwsSupplyC: 25,
  pumpSpeedPct: 83,
  pumpAvail: [true, true],
  runBoth: false,
  cduCapacityKw: 1000,
  leakRackId: null,
  leakLpm: 2,
  ambientC: 18,
  dryUaKwK: 300,
  chillers: 2,
  chillerKw: 2000,
}

export type LoopStatus = 'ok' | 'over-capacity' | 'setpoint-lost' | 'no-flow'

export interface PumpState {
  name: string
  available: boolean
  running: boolean
  speedPct: number
  rpm: number
  flowLpm: number
  headBar: number
  powerKw: number
}

export interface RackCooling {
  rackId: string
  liquidKw: number
  airKw: number
  flowLpm: number
  tIn: number
  tOut: number
}

export interface RowCooling {
  key: string // e.g. "1A"
  pod: number
  row: 'A' | 'B'
  cduId: string
  loadKw: number
  airKw: number
  capacityKw: number
  utilPct: number
  flowLpm: number
  designFlowLpm: number
  tSupply: number
  tReturn: number
  deltaT: number
  setpointHeld: boolean
  status: LoopStatus
  pumps: PumpState[]
  dpBar: number
  pressure: {
    suction: number
    discharge: number
    cduOut: number
    rackIn: number
    serverIn: number
    serverOut: number
    rackOut: number
    cduIn: number
  }
  fws: { flowLpm: number; maxFlowLpm: number; valvePct: number; tIn: number; tOut: number }
  hx: { uaKwK: number; effectiveness: number; ntu: number; approachK: number }
  racks: RackCooling[]
}

export interface GpuLive {
  caseC: number
  powerW: number
  throttle: number
  shutdown: boolean
  plateLpm: number
}

export interface CoolingState {
  /** present when values come from the transient simulation */
  live?: { t: number; gpu: Record<string, Partial<Record<'hgx-b200' | 'hgx-b300', GpuLive>>> }
  params: CoolingParams
  fluid: Fluid
  rows: RowCooling[]
  byRow: Record<string, RowCooling>
  totals: { itKw: number; liquidKw: number; airKw: number; pumpKw: number; fwsFlowLpm: number; fwsReturnC: number }
}

/* ───────── building blocks ───────── */

/** Counter-flow heat-exchanger effectiveness. */
export function effectiveness(ntu: number, cr: number): number {
  if (ntu <= 0) return 0
  if (Math.abs(1 - cr) < 1e-6) return ntu / (1 + ntu)
  const e = Math.exp(-ntu * (1 - cr))
  return (1 - e) / (1 - cr * e)
}

/** Inverse of effectiveness() for counter-flow. */
export function ntuFromEffectiveness(eps: number, cr: number): number {
  if (Math.abs(1 - cr) < 1e-6) return eps / (1 - eps)
  return Math.log((1 - eps * cr) / (1 - eps)) / (1 - cr)
}

export function velocity(lpm: number, idM: number): number {
  const area = (Math.PI * idM * idM) / 4
  return lpm / 60000 / area
}

/** Pump curve constants for a loop with design flow Vd [L/min]. */
export function pumpCurve(designLpm: number) {
  const k = ASSUME.designDpBar / designLpm ** 2 // system: Δp = k·V²
  const v1 = ASSUME.singlePumpFlowAtFull * designLpm
  const a = ASSUME.shutoffHeadBar / v1 ** 2 - k // pump: Δp = H0·s² − a·(V/n)²
  return { k, a, h0: ASSUME.shutoffHeadBar }
}

/** Operating point of n identical pumps in parallel at speed fraction s. */
export function operatingPoint(designLpm: number, n: number, s: number, kMult = 1) {
  if (n <= 0 || s <= 0) return { flowLpm: 0, dpBar: 0 }
  const { k, a, h0 } = pumpCurve(designLpm)
  // kMult > 1: extra system resistance (e.g. a blocked strainer) steepens the system curve
  const flow = Math.sqrt((h0 * s * s) / (k * kMult + a / (n * n)))
  return { flowLpm: flow, dpBar: k * kMult * flow * flow }
}

function hxDuty(uaKwK: number, cTcs: number, cFws: number, tHotIn: number, tColdIn: number) {
  const cMin = Math.min(cTcs, cFws)
  const cMax = Math.max(cTcs, cFws)
  if (cMin <= 0) return { q: 0, eps: 0, ntu: 0 }
  const ntu = uaKwK / cMin
  const eps = effectiveness(ntu, cMin / cMax)
  return { q: eps * cMin * Math.max(0, tHotIn - tColdIn), eps, ntu }
}

/** Liquid heat (kW) of one server at the given IT load. */
export function serverLiquidKw(type: 'hgx-b200' | 'hgx-b300', loadPct: number) {
  const s = SYSTEMS[type]
  return s.maxPowerKw.kw * s.liquidFraction.f * (loadPct / 100)
}

/** CDU rating → design TCS flow, max FWS flow and heat-exchanger UA (calibration, see ASSUME). */
export function cduDesign(params: Pick<CoolingParams, 'cduCapacityKw' | 'fluidId'>) {
  const fluid = FLUIDS[params.fluidId]
  const cap = params.cduCapacityKw
  const dTd = ASSUME.designDeltaTK
  const designLpm = ((cap * 1000) / (fluid.cp * dTd) / fluid.rho) * 60000
  const fwsMaxLpm = ((cap * 1000) / (WATER.cp * dTd) / WATER.rho) * 60000
  const c = cap / dTd // kW/K on each side at rating
  const epsRated = cap / (c * (ASSUME.ratedApproachK + dTd))
  const uaKwK = ntuFromEffectiveness(Math.min(epsRated, 0.98), 1) * c
  return { designLpm, fwsMaxLpm, uaKwK }
}

/** Heat-exchanger duty for given capacity rates (kW/K) and inlet temperatures. */
export function hxDutyKw(uaKwK: number, cTcs: number, cFws: number, tHotIn: number, tColdIn: number) {
  return hxDuty(uaKwK, cTcs, cFws, tHotIn, tColdIn)
}

/* ───────── main solver ───────── */

export function computeCooling(params: CoolingParams): CoolingState {
  const fluid = FLUIDS[params.fluidId]
  const load = params.itLoadPct / 100
  const rows: RowCooling[] = []

  const cap = params.cduCapacityKw
  const dTd = ASSUME.designDeltaTK
  const { designLpm, fwsMaxLpm, uaKwK } = cduDesign(params)

  for (const pod of [1, 2]) {
    for (const row of ['A', 'B'] as const) {
      const key = `${pod}${row}`
      const racks = RACKS.filter((r) => r.pod === pod && r.row === row)
      const budgets = racks.map((r) => rackBudget(r.items, dTd, fluid))
      const loadKw = budgets.reduce((s, b) => s + b.liquidHeatKw, 0) * load
      const airKw = budgets.reduce((s, b) => s + b.airHeatKw, 0) * load

      // pumps
      const [aOk, bOk] = params.pumpAvail
      const runA = aOk
      const runB = bOk && (params.runBoth || !aOk)
      const n = (runA ? 1 : 0) + (runB ? 1 : 0)
      const s = params.pumpSpeedPct / 100
      const op = operatingPoint(designLpm, n, s)
      const flowLpm = op.flowLpm
      const dp = op.dpBar
      const perPump = n > 0 ? flowLpm / n : 0
      const pumpPowerKw = n > 0 ? (perPump / 60000) * (dp * 1e5) / ASSUME.pumpEfficiency / 1000 : 0
      const pumps: PumpState[] = [
        ['Pump A', aOk, runA],
        ['Pump B', bOk, runB],
      ].map(([name, available, running]) => ({
        name: name as string,
        available: available as boolean,
        running: running as boolean,
        speedPct: running ? params.pumpSpeedPct : 0,
        rpm: running ? s * ASSUME.pumpMaxRpm : 0,
        flowLpm: running ? perPump : 0,
        headBar: running ? dp : 0,
        powerKw: running ? pumpPowerKw : 0,
      }))

      const p0 = ASSUME.staticPressureBar
      const d = ASSUME.dpSplit
      const pressure = {
        suction: p0,
        discharge: p0 + dp,
        cduOut: p0 + dp * (1 - d.cdu),
        rackIn: p0 + dp * (1 - d.cdu - d.supplyPipe),
        serverIn: p0 + dp * (1 - d.cdu - d.supplyPipe - d.rackIn),
        serverOut: p0 + dp * (d.rackOut + d.returnPipe),
        rackOut: p0 + dp * d.returnPipe,
        cduIn: p0,
      }

      const base = {
        key,
        pod,
        row,
        cduId: `CDU-P${pod}${row}`,
        loadKw,
        airKw,
        capacityKw: cap,
        utilPct: (loadKw / cap) * 100,
        designFlowLpm: designLpm,
        pumps,
        dpBar: dp,
        pressure,
      }

      if (flowLpm <= 0) {
        rows.push({
          ...base,
          flowLpm: 0,
          tSupply: NaN,
          tReturn: NaN,
          deltaT: NaN,
          setpointHeld: false,
          status: 'no-flow',
          fws: { flowLpm: 0, maxFlowLpm: fwsMaxLpm, valvePct: 0, tIn: params.fwsSupplyC, tOut: params.fwsSupplyC },
          hx: { uaKwK, effectiveness: 0, ntu: 0, approachK: NaN },
          racks: racks.map((r, i) => ({ rackId: r.id, liquidKw: budgets[i].liquidHeatKw * load, airKw: budgets[i].airHeatKw * load, flowLpm: 0, tIn: NaN, tOut: NaN })),
        })
        continue
      }

      const cTcs = (lpmToMass(flowLpm, fluid.rho) * fluid.cp) / 1000 // kW/K
      const dT = loadKw / cTcs
      const tf = params.fwsSupplyC
      let ts = params.tcsSupplySetC
      let held = true
      let fwsLpm = fwsMaxLpm
      const cFws = (lpm: number) => (lpmToMass(lpm, WATER.rho) * WATER.cp) / 1000

      const qAtMax = hxDuty(uaKwK, cTcs, cFws(fwsMaxLpm), ts + dT, tf).q
      if (loadKw <= 1e-9) {
        fwsLpm = 0
      } else if (qAtMax >= loadKw) {
        // control valve throttles FWS flow until HX duty equals the load
        let lo = 0
        let hi = fwsMaxLpm
        for (let i = 0; i < 60; i++) {
          const mid = (lo + hi) / 2
          if (hxDuty(uaKwK, cTcs, cFws(mid), ts + dT, tf).q >= loadKw) hi = mid
          else lo = mid
        }
        fwsLpm = hi
      } else {
        // valve fully open and still short: supply temperature drifts above setpoint
        held = false
        const { eps } = hxDuty(uaKwK, cTcs, cFws(fwsMaxLpm), 1, 0)
        const cMin = Math.min(cTcs, cFws(fwsMaxLpm))
        ts = tf + loadKw / (eps * cMin) - dT
      }
      const tr = ts + dT
      const hxFinal = hxDuty(uaKwK, cTcs, cFws(fwsLpm), tr, tf)
      const fwsOut = fwsLpm > 0 ? tf + loadKw / cFws(fwsLpm) : tf

      const utilPct = (loadKw / cap) * 100
      const status: LoopStatus = !held ? 'setpoint-lost' : utilPct > 100 ? 'over-capacity' : 'ok'
      rows.push({
        ...base,
        flowLpm,
        tSupply: ts,
        tReturn: tr,
        deltaT: dT,
        setpointHeld: held,
        status,
        fws: { flowLpm: fwsLpm, maxFlowLpm: fwsMaxLpm, valvePct: (fwsLpm / fwsMaxLpm) * 100, tIn: tf, tOut: fwsOut },
        hx: { uaKwK, effectiveness: hxFinal.eps, ntu: hxFinal.ntu, approachK: ts - tf },
        racks: racks.map((r, i) => {
          const q = budgets[i].liquidHeatKw * load
          return { rackId: r.id, liquidKw: q, airKw: budgets[i].airHeatKw * load, flowLpm: loadKw > 0 ? (flowLpm * q) / loadKw : 0, tIn: ts, tOut: tr }
        }),
      })
    }
  }

  const byRow = Object.fromEntries(rows.map((r) => [r.key, r]))
  const fwsFlow = rows.reduce((s, r) => s + r.fws.flowLpm, 0)
  const fwsReturn = fwsFlow > 0 ? rows.reduce((s, r) => s + r.fws.flowLpm * r.fws.tOut, 0) / fwsFlow : params.fwsSupplyC
  const liquidKw = rows.reduce((s, r) => s + r.loadKw, 0)
  const airKw = rows.reduce((s, r) => s + r.airKw, 0)
  const itKw = RACKS.reduce((s, r) => s + rackBudget(r.items, 10, fluid).powerKw, 0) * load
  return {
    params,
    fluid,
    rows,
    byRow,
    totals: {
      itKw,
      liquidKw,
      airKw,
      pumpKw: rows.reduce((s, r) => s + r.pumps.reduce((p, q) => p + q.powerKw, 0), 0),
      fwsFlowLpm: fwsFlow,
      fwsReturnC: fwsReturn,
    },
  }
}

/* ───────── server / GPU level ───────── */

export interface GpuCooling {
  index: number
  powerW: number
  plateLpm: number
  plateVelocity: number
  tCoolantIn: number
  tCoolantOut: number
  caseC: number
  rthKW: number
  /** 1 = full clocks; < 1 = thermally throttled (transient sim only) */
  throttle?: number
  shutdown?: boolean
}

export interface ServerCooling {
  liquidKw: number
  flowLpm: number
  tIn: number
  tOut: number
  pIn: number
  pOut: number
  gpus: GpuCooling[]
}

export function rowKeyOf(rack: Pick<RackDef, 'pod' | 'row'>) {
  return `${rack.pod}${rack.row}`
}

export function serverCooling(state: CoolingState, rack: RackDef, item: RackItem): ServerCooling | null {
  if (!isServer(item.type)) return null
  const row = state.byRow[rowKeyOf(rack)]
  const sys = SYSTEMS[item.type]
  const q = serverLiquidKw(item.type, state.params.itLoadPct)
  const flow = row.loadKw > 0 ? (row.flowLpm * q) / row.loadKw : 0
  const gpuW = sys.gpuTdpW.w * (state.params.itLoadPct / 100)
  const plateLpm = q > 0 ? (flow * gpuW) / 1000 / q : 0
  const live = state.live?.gpu[rowKeyOf(rack)]?.[item.type]
  if (live) {
    const rth = live.plateLpm > 0 ? Math.min(ASSUME.plateRthKW * Math.pow(live.plateLpm / ASSUME.plateRefLpm, -0.8), 0.5) : 0.5
    const gpusLive: GpuCooling[] = Array.from({ length: sys.gpus }, (_, i) => ({
      index: i,
      powerW: live.powerW,
      plateLpm: live.plateLpm,
      plateVelocity: velocity(live.plateLpm, ASSUME.pipeId.plate),
      tCoolantIn: row.tSupply,
      tCoolantOut: row.tReturn,
      caseC: live.caseC,
      rthKW: rth,
      throttle: live.throttle,
      shutdown: live.shutdown,
    }))
    return { liquidKw: q, flowLpm: flow, tIn: row.tSupply, tOut: row.tReturn, pIn: row.pressure.serverIn, pOut: row.pressure.serverOut, gpus: gpusLive }
  }
  const gpus: GpuCooling[] = Array.from({ length: sys.gpus }, (_, i) => {
    const rth = plateLpm > 0 ? ASSUME.plateRthKW * Math.pow(plateLpm / ASSUME.plateRefLpm, -0.8) : Infinity
    const tOut = row.tSupply + row.deltaT
    return {
      index: i,
      powerW: gpuW,
      plateLpm,
      plateVelocity: velocity(plateLpm, ASSUME.pipeId.plate),
      tCoolantIn: row.tSupply,
      tCoolantOut: tOut,
      caseC: row.tSupply + row.deltaT / 2 + gpuW * rth,
      rthKW: rth,
    }
  })
  return { liquidKw: q, flowLpm: flow, tIn: row.tSupply, tOut: row.tReturn, pIn: row.pressure.serverIn, pOut: row.pressure.serverOut, gpus }
}
