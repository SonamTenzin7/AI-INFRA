/**
 * Design verification by simulation: each scenario runs the coupled thermal + power + fault
 * models (the same code as the live hall) on the draft design, headless, and records what
 * happened. Pass criteria are the brief's; the models are SIMPLIFIED EDUCATIONAL MODELS.
 */
import { withLayout } from '../data/layout'
import { DEFAULT_ALARM_CFG } from '../sim/alarms'
import type { CoolingParams } from '../sim/cooling'
import { NO_FAULTS, type FaultParams } from '../sim/faults'
import type { ElecParams } from '../sim/power'
import { makeWorld, stepWorld, worldAlarms, worldGpuMax, type World } from '../sim/world'
import { BRIEF, coolingOf, elecOf, hallSpecOf, type FacilityDesign } from './design'

export interface ScenarioResult {
  id: string
  title: string
  what: string
  /** null = informational (a risk to report, not a requirement) */
  pass: boolean | null
  criteria: { label: string; ok: boolean }[]
  metrics: [string, string][]
  notes: string[]
  simS: number
}

interface Track {
  gpuPeak: number
  lostGroups: Set<string>
  throttled: Set<string>
  capped: Set<string>
  minFlowFrac: number
  firstShutdownS: number | null
  firstThrottleS: number | null
  busTrips: Set<string>
  minSoc: number
}

function track(w: World, t0: number, base: Record<string, number>, tr: Track) {
  tr.gpuPeak = Math.max(tr.gpuPeak, worldGpuMax(w))
  for (const r of w.sim.rows) {
    if (base[r.key] > 0) tr.minFlowFrac = Math.min(tr.minFlowFrac, r.flowLpm / base[r.key])
    for (const g of r.groups) {
      const id = `${g.rackId}:${g.type}`
      if (g.shutdown || g.unpowered) {
        tr.lostGroups.add(id)
        tr.firstShutdownS ??= w.sim.t - t0
      }
      if (g.throttle < 0.98) {
        tr.throttled.add(id)
        tr.firstThrottleS ??= w.sim.t - t0
      }
      if (g.capped) tr.capped.add(id)
    }
  }
  for (const b of w.pw.buses) if (b.tripped) tr.busTrips.add(b.key)
  tr.minSoc = Math.min(tr.minSoc, ...w.pw.sides.map((s) => s.soc))
}

function run(cp: CoolingParams, ep: ElecParams, f: FaultParams, seconds: number) {
  const w = makeWorld(cp, ep)
  const base = Object.fromEntries(w.sim.rows.map((r) => [r.key, r.flowLpm]))
  w.f = f
  const t0 = w.sim.t
  const tr: Track = { gpuPeak: 0, lostGroups: new Set(), throttled: new Set(), capped: new Set(), minFlowFrac: 1, firstShutdownS: null, firstThrottleS: null, busTrips: new Set(), minSoc: 1 }
  let i = 0
  stepWorld(w, seconds, () => {
    if (i++ % 10 === 0) track(w, t0, base, tr)
  })
  track(w, t0, base, tr)
  return { w, tr }
}

const held = (w: World) => w.sim.rows.every((r) => r.flowLpm > 1 && Math.abs(r.tS - w.cp.tcsSupplySetC) < 0.5)
const critical = (w: World) => worldAlarms(w, DEFAULT_ALARM_CFG).filter((a) => a.severity === 'critical')
const f1 = (x: number) => x.toFixed(1)
const f0 = (x: number) => x.toFixed(0)
const pct = (x: number) => `${(x * 100).toFixed(0)} %`

export interface Scenario {
  id: string
  title: string
  what: string
  run: (d: FacilityDesign) => ScenarioResult
}

function worstRow(w: World) {
  return w.sim.rows.reduce((m, r) => (r.qLiquidKw > m.qLiquidKw ? r : m)).key
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'normal',
    title: `Normal operation · 100 % IT load · ${BRIEF.normalAmbientC} °C outdoor`,
    what: 'Ten simulated minutes at full load on a normal day.',
    run: (d) => {
      const S = 600
      const { w, tr } = run(coolingOf(d), elecOf(d), NO_FAULTS, S)
      const crit = critical(w)
      const t = w.pw.totals
      const criteria = [
        { label: 'Every CDU holds its TCS supply setpoint', ok: held(w) },
        { label: `Hottest GPU below ${BRIEF.gpuLimitC} °C`, ok: tr.gpuPeak < BRIEF.gpuLimitC },
        { label: 'No GPU throttled, capped or lost', ok: tr.throttled.size + tr.capped.size + tr.lostGroups.size === 0 },
        { label: 'No critical alarm', ok: crit.length === 0 },
      ]
      return {
        id: 'normal',
        title: '',
        what: '',
        pass: criteria.every((c) => c.ok),
        criteria,
        metrics: [
          ['Hottest GPU', `${f1(tr.gpuPeak)} °C`],
          ['IT power', `${f0(t.itKw)} kW`],
          ['Facility power', `${f0(t.facilityKw)} kW`],
          ['PUE', (t.pue ?? 0).toFixed(3)],
          ['UPS load A / B', `${pct(w.pw.sides[0].upsLoadFrac)} / ${pct(w.pw.sides[1].upsLoadFrac)}`],
          ['Facility water supply', `${f1(w.sim.plant.tSup)} °C (chillers ${f0(w.sim.plant.qChKw)} kW)`],
        ],
        notes: crit.map((a) => a.message),
        simS: S,
      }
    },
  },
  {
    id: 'design-day',
    title: `Design hot day · ${BRIEF.designAmbientC} °C outdoor · one chiller out (N−1)`,
    what: 'Thirty simulated minutes at full load on the design hot day with one trim chiller failed.',
    run: (d) => {
      const S = 1800
      const fail = Math.min(1, d.cooling.chillers)
      const { w, tr } = run(coolingOf(d, { ambientC: BRIEF.designAmbientC }), elecOf(d), { ...NO_FAULTS, chillersFailed: fail }, S)
      const crit = critical(w)
      const pl = w.sim.plant
      const criteria = [
        { label: 'Facility water held at its setpoint (± 0.5 K)', ok: Math.abs(pl.tSup - w.cp.fwsSupplyC) < 0.5 },
        { label: 'Every CDU holds its TCS supply setpoint', ok: held(w) },
        { label: `Hottest GPU below ${BRIEF.gpuLimitC} °C`, ok: tr.gpuPeak < BRIEF.gpuLimitC },
        { label: 'No critical alarm', ok: crit.length === 0 },
      ]
      return {
        id: 'design-day',
        title: '',
        what: '',
        pass: criteria.every((c) => c.ok),
        criteria,
        metrics: [
          ['Facility water supply', `${f1(pl.tSup)} °C (set ${w.cp.fwsSupplyC} °C)`],
          ['Dry coolers', `${f0(pl.qFreeKw)} kW`],
          ['Chillers', `${f0(pl.qChKw)} kW (${pl.chAvail} of ${pl.chTotal} available)`],
          ['Hottest GPU', `${f1(tr.gpuPeak)} °C`],
          ['PUE on the hot day', (w.pw.totals.pue ?? 0).toFixed(3)],
        ],
        notes: crit.map((a) => a.message),
        simS: S,
      }
    },
  },
  {
    id: 'pump-trip',
    title: 'CDU duty pump trips (most loaded row)',
    what: 'The running pump of the most heavily loaded row trips; the standby pump must take over.',
    run: (d) => {
      const S = 120
      const probe = makeWorld(coolingOf(d), elecOf(d))
      const row = worstRow(probe)
      const { w, tr } = run(coolingOf(d), elecOf(d), { ...NO_FAULTS, pumpTrip: { [row]: [true, false] } }, S)
      const r = w.sim.rows.find((x) => x.key === row)!
      const criteria = [
        { label: 'Standby pump running at the end', ok: r.pumps[1].running },
        { label: 'No GPU shut down', ok: tr.lostGroups.size === 0 },
        { label: 'No GPU throttled', ok: tr.throttled.size === 0 },
        { label: 'Flow back above 95 % of normal', ok: r.flowLpm >= probe.sim.rows.find((x) => x.key === row)!.flowLpm * 0.95 },
      ]
      return {
        id: 'pump-trip',
        title: '',
        what: '',
        pass: criteria.every((c) => c.ok),
        criteria,
        metrics: [
          ['Row', row],
          ['Lowest flow during failover', pct(tr.minFlowFrac)],
          ['Hottest GPU during the event', `${f1(tr.gpuPeak)} °C`],
          ['Final flow', `${f0(r.flowLpm)} L/min`],
        ],
        notes: [],
        simS: S,
      }
    },
  },
  {
    id: 'ups-loss',
    title: 'UPS A output lost (2N: side B carries everything)',
    what: 'UPS A’s inverter and static bypass are both lost; every load moves to side B.',
    run: (d) => {
      const S = 120
      const { w: w2, tr: t2 } = run(coolingOf(d), elecOf(d, { upsOutputFail: [true, false] }), NO_FAULTS, S)
      const b = w2.pw.sides[1]
      const busMax = Math.max(...w2.pw.buses.filter((x) => x.side === 'B').map((x) => x.amps / w2.ep.buswayRatingA))
      const criteria = [
        { label: 'No GPU loses power or shuts down', ok: t2.lostGroups.size === 0 },
        { label: 'UPS B within its rating (≤ 100 %)', ok: b.upsLoadFrac <= 1 },
        { label: 'No busway breaker trips', ok: t2.busTrips.size === 0 },
      ]
      const notes = t2.capped.size
        ? [`${t2.capped.size} rack/server-type group(s) were power-capped on one feed (2 of 4 PSUs). Performance is reduced; this is reported as a risk.`]
        : []
      return {
        id: 'ups-loss',
        title: '',
        what: '',
        pass: criteria.every((c) => c.ok),
        criteria,
        metrics: [
          ['UPS B load', pct(b.upsLoadFrac)],
          ['Highest side-B busway', pct(busMax)],
          ['GPU groups power-capped', String(t2.capped.size)],
          ['Hottest GPU', `${f1(t2.gpuPeak)} °C`],
        ],
        notes,
        simS: S,
      }
    },
  },
  {
    id: 'utility-loss',
    title: 'Utility outage on both sides',
    what: 'Both utility feeds fail. UPS batteries carry the load until the generators start and the ATSs transfer.',
    run: (d) => {
      const S = 120
      const { w, tr } = run(coolingOf(d), elecOf(d, { utility: [false, false] }), NO_FAULTS, S)
      const onGen = w.pw.sides.every((s) => s.source === 'gen')
      const criteria = [
        { label: 'Both sides running on generator', ok: onGen },
        { label: 'No GPU loses power or shuts down', ok: tr.lostGroups.size === 0 },
        { label: 'No busway breaker trips', ok: tr.busTrips.size === 0 },
      ]
      return {
        id: 'utility-loss',
        title: '',
        what: '',
        pass: criteria.every((c) => c.ok),
        criteria,
        metrics: [
          ['Lowest battery state of charge', pct(tr.minSoc)],
          ['Sources at end', w.pw.sides.map((s) => `${s.side}: ${s.source}`).join(' · ')],
          ['Hottest GPU', `${f1(tr.gpuPeak)} °C`],
        ],
        notes: [],
        simS: S,
      }
    },
  },
  {
    id: 'cdu-loss',
    title: 'Whole CDU lost (controller trip, most loaded row) · informational',
    what: 'One CDU stops completely. With one CDU per row there is no redundancy at this level; the result measures how long the row survives.',
    run: (d) => {
      const S = 300
      const probe = makeWorld(coolingOf(d), elecOf(d))
      const row = worstRow(probe)
      const { tr } = run(coolingOf(d), elecOf(d), { ...NO_FAULTS, cdu: { [row]: 'trip' } }, S)
      return {
        id: 'cdu-loss',
        title: '',
        what: '',
        pass: null,
        criteria: [],
        metrics: [
          ['Row', row],
          ['First GPU throttling after', tr.firstThrottleS === null ? `not within ${S} s` : `${f0(tr.firstThrottleS)} s`],
          ['First GPU shutdown after', tr.firstShutdownS === null ? `not within ${S} s` : `${f0(tr.firstShutdownS)} s`],
          ['GPU groups lost', String(tr.lostGroups.size)],
        ],
        notes: ['Single CDU per row: a CDU failure stops that row (and stalls its pod’s job). Options: a CDU per half-row with cross-tie valves, N+1 CDUs on a shared secondary header, or accepting the risk with fast repair and spares.'],
        simS: S,
      }
    },
  },
]

export function runScenario(d: FacilityDesign, s: Scenario): ScenarioResult {
  const r = withLayout(hallSpecOf(d), () => s.run(d))
  return { ...r, id: s.id, title: s.title, what: s.what }
}

export const requiredScenarios = SCENARIOS.filter((s) => s.id !== 'cdu-loss').map((s) => s.id)
