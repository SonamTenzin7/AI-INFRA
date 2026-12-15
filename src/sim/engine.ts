import { create } from 'zustand'
import { useAppStore } from '../store/useAppStore'
import { lpmToMass } from './coolant'
import { ASSUME, cduDesign, computeCooling, operatingPoint, pumpCurve, type CoolingParams, type CoolingState, type LoopStatus, type RowCooling } from './cooling'
import { DYN, initSim, resetGpus, stepSim, syncFaults, type JobDyn, type PlantDyn, type RowDyn, type SimEvent, type SimState } from './thermal'
import { FLUIDS } from './coolant'
import { initPower, resetBreakers, stepPower, type PowerState } from './power'
import { ackAlarm, ackAll, conditions, gpuUtilPct, newAlarmState, updateAlarms, type Alarm, type AlarmState } from './alarms'
import { refillLoops } from './thermal'

export interface Sample {
  t: number
  tS: number
  tR: number
  gpuMax: number
  flow: number
  throttle: number
}

export interface PowerSample {
  t: number
  upsA: number
  upsB: number
  socA: number
  socB: number
  it: number
}

/** Site-level sample for the dashboard charts. */
export interface SiteSample {
  t: number
  gpuMax: number
  cpuMax: number
  tSup: number
  tRet: number
  flow: number
  itKw: number
  facKw: number
  pue: number | null
  util: number
  cduMax: number
}

export interface Snapshot {
  t: number
  rows: RowDyn[]
  events: SimEvent[]
  plant: PlantDyn
  jobs: JobDyn[]
  netDown: string[]
  power: PowerState
  alarms: { active: Alarm[]; history: Alarm[] }
}

interface SimUi {
  running: boolean
  speed: number
  snap: Snapshot
  history: Record<string, Sample[]>
  powerHistory: PowerSample[]
  siteHistory: SiteSample[]
  setRunning: (v: boolean) => void
  setSpeed: (v: number) => void
  settle: () => void
  resetGpus: () => void
  resetBreakers: () => void
  ack: (id: string) => void
  ackAll: () => void
  repairLeak: () => void
  /** clear every injected fault, then run the operator recovery actions */
  recoverAll: () => void
}

const HISTORY_MAX = 900
const TICK_MS = 50

let sim: SimState = initSim(useAppStore.getState().cooling)
syncFaults(sim, useAppStore.getState().faults)
let power: PowerState = initPower()
stepPower(power, sim, useAppStore.getState().cooling, useAppStore.getState().elec, 0)
let history: Record<string, Sample[]> = {}
let powerHistory: PowerSample[] = []
let siteHistory: SiteSample[] = []
let alarms: AlarmState = newAlarmState()
let lastAlarmT = -Infinity
let lastSampleT = -Infinity

function clone(s: SimState): Snapshot {
  return {
    t: s.t,
    rows: s.rows.map((r) => ({ ...r, pumps: [{ ...r.pumps[0] }, { ...r.pumps[1] }], groups: r.groups.map((g) => ({ ...g, items: g.items.slice() })) })),
    events: s.events.slice(-60),
    plant: { ...s.plant },
    jobs: s.jobs.map((j) => ({ ...j })),
    netDown: s.netDown.slice(),
    power: structuredClone(power),
    alarms: { active: alarms.active.map((a) => ({ ...a })), history: alarms.history.slice(0, 50) },
  }
}

/** Charts (Recharts → Immer) freeze what they receive, so publish copies, never the live buffers. */
const publishHistory = () => ({
  history: Object.fromEntries(Object.entries(history).map(([k, v]) => [k, v.slice()])),
  powerHistory: powerHistory.slice(),
  siteHistory: siteHistory.slice(),
})

function sample() {
  for (const r of sim.rows) {
    const h = (history[r.key] ??= [])
    h.push({
      t: sim.t,
      tS: r.tS,
      tR: r.tR,
      gpuMax: Math.max(...r.groups.map((g) => g.caseC)),
      flow: r.flowLpm,
      throttle: Math.min(...r.groups.map((g) => (g.shutdown ? 0 : g.throttle))),
    })
    if (h.length > HISTORY_MAX) h.splice(0, h.length - HISTORY_MAX)
  }
  const [a, b] = power.sides
  powerHistory.push({ t: sim.t, upsA: a.upsOutKw, upsB: b.upsOutKw, socA: a.soc * 100, socB: b.soc * 100, it: power.totals.itKw })
  if (powerHistory.length > HISTORY_MAX) powerHistory.splice(0, powerHistory.length - HISTORY_MAX)
  const cp = useAppStore.getState().cooling
  const flow = sim.rows.reduce((x, r) => x + r.flowLpm, 0)
  const groups = sim.rows.flatMap((r) => r.groups)
  siteHistory.push({
    t: sim.t,
    gpuMax: Math.max(...groups.map((g) => g.caseC)),
    cpuMax: Math.max(...groups.map((g) => g.cpuC)),
    tSup: flow > 0 ? sim.rows.reduce((x, r) => x + r.tS * r.flowLpm, 0) / flow : sim.rows.reduce((x, r) => x + r.tS, 0) / sim.rows.length,
    tRet: flow > 0 ? sim.rows.reduce((x, r) => x + r.tR * r.flowLpm, 0) / flow : sim.rows.reduce((x, r) => x + r.tR, 0) / sim.rows.length,
    flow,
    itKw: power.totals.itKw,
    facKw: power.totals.facilityKw,
    pue: power.totals.pue,
    util: gpuUtilPct(sim),
    cduMax: Math.max(...sim.rows.map((r) => (r.qLiquidKw / cp.cduCapacityKw) * 100)),
  })
  if (siteHistory.length > HISTORY_MAX) siteHistory.splice(0, siteHistory.length - HISTORY_MAX)
  lastSampleT = sim.t
}

export const useSim = create<SimUi>()((set, get) => ({
  running: true,
  speed: 1,
  snap: clone(sim),
  history: {},
  powerHistory: [],
  siteHistory: [],
  setRunning: (running) => set({ running }),
  setSpeed: (speed) => set({ speed }),
  settle: () => {
    const { cooling, elec, faults } = useAppStore.getState()
    sim = initSim(cooling)
    syncFaults(sim, faults)
    power = initPower()
    stepPower(power, sim, cooling, elec, 0)
    history = {}
    powerHistory = []
    siteHistory = []
    alarms = newAlarmState()
    lastAlarmT = -Infinity
    lastSampleT = -Infinity
    sample()
    set({ snap: clone(sim), ...publishHistory() })
  },
  resetGpus: () => {
    resetGpus(sim)
    set({ snap: clone(sim) })
    void get
  },
  resetBreakers: () => {
    resetBreakers(power, sim)
    set({ snap: clone(sim) })
  },
  ack: (id) => {
    ackAlarm(alarms, id, sim.t)
    set({ snap: clone(sim) })
  },
  ackAll: () => {
    ackAll(alarms, sim.t)
    set({ snap: clone(sim) })
  },
  repairLeak: () => {
    useAppStore.getState().setCooling({ leakRackId: null })
    refillLoops(sim)
    set({ snap: clone(sim) })
  },
  recoverAll: () => {
    const app = useAppStore.getState()
    app.clearFaults()
    app.setCooling({ leakRackId: null })
    app.setElec({ upsFault: [false, false], upsOutputFail: [false, false] })
    const { cooling, elec, faults } = useAppStore.getState()
    syncFaults(sim, faults)
    refillLoops(sim)
    // power first so feeds and PSU states are current, then clear latches
    stepPower(power, sim, cooling, elec, 0)
    resetBreakers(power, sim)
    stepPower(power, sim, cooling, elec, 0)
    for (const r of sim.rows) r.groups.forEach((g, i) => (g.unpowered = power.supply[r.key]?.unpowered[i] ?? g.unpowered))
    resetGpus(sim)
    set({ snap: clone(sim) })
  },
}))

/* fixed-step loop: `speed` simulated steps of 50 ms per 50 ms of wall time */
function advance(steps: number) {
  const ui = useSim.getState()
  const { cooling: p, elec, faults } = useAppStore.getState()
  for (let i = 0; i < steps; i++) {
    syncFaults(sim, faults)
    stepPower(power, sim, p, elec, DYN.stepS)
    stepSim(sim, p, DYN.stepS, power.supply, faults)
    if (sim.t - lastAlarmT >= 0.25) {
      const { alarmCfg } = useAppStore.getState()
      updateAlarms(alarms, conditions(sim, power, p, elec, alarmCfg), sim.t, alarmCfg, sim.events)
      lastAlarmT = sim.t
    }
    if (sim.t - lastSampleT >= Math.max(1, ui.speed / 10)) sample()
  }
}

/** Advance the simulation by `seconds` synchronously (used by the curriculum tests). */
export function runFor(seconds: number) {
  advance(Math.round(seconds / DYN.stepS))
  useSim.setState({ snap: clone(sim), ...publishHistory() })
}

let tick = 0
let started = false
export function startEngine() {
  if (started) return
  started = true
  sample()
  setInterval(() => {
    const ui = useSim.getState()
    if (!ui.running) return
    advance(Math.max(1, Math.round((ui.speed * TICK_MS) / 1000 / DYN.stepS)))
    if (++tick % 2 === 0) useSim.setState({ snap: clone(sim), ...publishHistory() })
  }, TICK_MS)
}

/* ───────── merge live values into the CoolingState shape used everywhere ───────── */

function liveRow(steady: RowCooling, d: RowDyn, p: CoolingParams): RowCooling {
  const { designLpm, fwsMaxLpm } = cduDesign(p)
  const fl = FLUIDS[p.fluidId]
  const { k } = pumpCurve(designLpm)
  const flow = d.flowLpm
  const dpClean = k * flow * flow
  // a blocked CDU strainer adds its loss inside the CDU (pump discharge rises, CDU outlet does not)
  const dpStrainer = k * (d.kMult - 1) * flow * flow
  const dp = dpClean + dpStrainer
  const running = d.pumps.filter((x) => x.running).length
  const opFlow = operatingPoint(designLpm, running, p.pumpSpeedPct / 100, d.kMult).flowLpm
  const spin = opFlow > 0 ? Math.min(1, flow / opFlow) : 0
  const perPump = running > 0 ? flow / running : 0
  const pumpKw = running > 0 ? ((perPump / 60000) * (dp * 1e5)) / ASSUME.pumpEfficiency / 1000 : 0
  const pz = ASSUME.dpSplit
  const p0 = ASSUME.staticPressureBar
  const fwsLpm = d.valve * fwsMaxLpm
  const cT = (lpmToMass(flow, fl.rho) * fl.cp) / 1000
  const cF = (lpmToMass(fwsLpm, 995) * 4180) / 1000
  const cMin = Math.min(cT, cF)
  const eps = cMin > 0 && d.tR > d.fwsInC ? d.qHxKw / (cMin * (d.tR - d.fwsInC)) : 0
  const util = (d.qLiquidKw / p.cduCapacityKw) * 100
  const status: LoopStatus =
    flow < 1 ? 'no-flow' : d.valve > 0.99 && d.tS > p.tcsSupplySetC + 0.3 ? 'setpoint-lost' : util > 100 ? 'over-capacity' : 'ok'
  return {
    ...steady,
    loadKw: d.qLiquidKw,
    utilPct: util,
    flowLpm: flow,
    tSupply: d.tS,
    tReturn: d.tR,
    deltaT: d.tR - d.tS,
    setpointHeld: Math.abs(d.tS - p.tcsSupplySetC) < 0.3,
    status,
    dpBar: dp,
    pumps: steady.pumps.map((sp, i) => ({
      ...sp,
      available: d.pumps[i].available,
      running: d.pumps[i].running,
      speedPct: d.pumps[i].running ? p.pumpSpeedPct : 0,
      rpm: d.pumps[i].running ? (p.pumpSpeedPct / 100) * ASSUME.pumpMaxRpm * spin : 0,
      flowLpm: d.pumps[i].running ? perPump : 0,
      headBar: d.pumps[i].running ? dp : 0,
      powerKw: d.pumps[i].running ? pumpKw : 0,
    })),
    pressure: {
      suction: p0,
      discharge: p0 + dp,
      cduOut: p0 + dpClean * (1 - pz.cdu),
      rackIn: p0 + dpClean * (1 - pz.cdu - pz.supplyPipe),
      serverIn: p0 + dpClean * (1 - pz.cdu - pz.supplyPipe - pz.rackIn),
      serverOut: p0 + dpClean * (pz.rackOut + pz.returnPipe),
      rackOut: p0 + dpClean * pz.returnPipe,
      cduIn: p0,
    },
    fws: { flowLpm: fwsLpm, maxFlowLpm: fwsMaxLpm, valvePct: d.valve * 100, tIn: d.fwsInC, tOut: d.fwsOutC },
    hx: { ...steady.hx, uaKwK: steady.hx.uaKwK * d.uaMult, effectiveness: eps, ntu: cMin > 0 ? (steady.hx.uaKwK * d.uaMult) / cMin : 0, approachK: d.tS - d.fwsInC },
    racks: steady.racks.map((r) => ({
      ...r,
      flowLpm: steady.loadKw > 0 ? (flow * r.liquidKw) / steady.loadKw : flow / steady.racks.length,
      tIn: d.tS,
      tOut: d.tR,
    })),
  }
}

/** Hottest group (the one an operator would look at first). */
function worst<T extends { caseC: number; shutdown: boolean }>(gs: T[]): T | undefined {
  return gs.reduce<T | undefined>((m, g) => (!m || (g.shutdown && !m.shutdown) || (g.shutdown === m.shutdown && g.caseC > m.caseC) ? g : m), undefined)
}

let liveCache: { snap: Snapshot; p: CoolingParams; s: CoolingState } | null = null

export function liveCooling(steady: CoolingState, snap: Snapshot, p: CoolingParams): CoolingState {
  if (liveCache && liveCache.snap === snap && liveCache.p === p) return liveCache.s
  const rows = steady.rows.map((r) => {
    const d = snap.rows.find((x) => x.key === r.key)
    return d ? liveRow(r, d, p) : r
  })
  const fwsFlow = rows.reduce((a, r) => a + r.fws.flowLpm, 0)
  const s: CoolingState = {
    ...steady,
    live: {
      t: snap.t,
      gpu: Object.fromEntries(
        snap.rows.map((d) => [
          d.key,
          Object.fromEntries(
            (['hgx-b200', 'hgx-b300'] as const)
              .map((t) => [t, worst(d.groups.filter((g) => g.type === t))] as const)
              .filter(([, g]) => g)
              .map(([t, g]) => [t, { caseC: g!.caseC, powerW: g!.powerW, throttle: g!.throttle, shutdown: g!.shutdown, plateLpm: g!.plateLpm }]),
          ),
        ]),
      ),
    },
    rows,
    byRow: Object.fromEntries(rows.map((r) => [r.key, r])),
    totals: {
      ...steady.totals,
      liquidKw: rows.reduce((a, r) => a + r.loadKw, 0),
      pumpKw: rows.reduce((a, r) => a + r.pumps.reduce((b, q) => b + q.powerKw, 0), 0),
      fwsFlowLpm: fwsFlow,
      fwsReturnC: fwsFlow > 0 ? rows.reduce((a, r) => a + r.fws.flowLpm * r.fws.tOut, 0) / fwsFlow : snap.plant.tSup,
    },
  }
  liveCache = { snap, p, s }
  return s
}

export { computeCooling }
