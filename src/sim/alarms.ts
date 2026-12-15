/**
 * Alarm system (educational, loosely after ISA-18.2 / IEC 62682 alarm management):
 *  - conditions are evaluated from the live simulation every 0.25 s of sim time
 *  - on-delay: a condition must persist `onDelayS` before it raises an alarm (anti-chatter)
 *  - states: active-unacknowledged → active-acknowledged → cleared;
 *            a condition that clears before acknowledgement stays listed until acknowledged
 *  - severity can escalate warning → critical (re-annunciates: acknowledgement is cleared)
 * Thresholds are user-configurable (AlarmCfg); defaults are educational assumptions.
 */
import { ROW_ENDS, RACKS } from '../data/layout'
import { FLUIDS } from './coolant'
import { ASSUME, type CoolingParams } from './cooling'
import type { ElecParams, PowerState } from './power'
import { tankLevel, DYN, type SimEvent, type SimState } from './thermal'

export type Severity = 'warning' | 'critical'
export type AlarmSource = 'GPU' | 'CPU' | 'Coolant' | 'CDU' | 'Pump' | 'Leak' | 'Rack power' | 'Electrical'

export type AlarmLocation =
  | { kind: 'rack'; id: string }
  | { kind: 'cdu'; id: string }
  | { kind: 'power'; equip: 'ups' | 'gen' | 'busway' | 'lv'; side: 'A' | 'B'; row?: string }

export interface AlarmCfg {
  gpuWarnC: number
  gpuCritC: number
  cpuWarnC: number
  cpuCritC: number
  /** flow ÷ flow needed for the design ΔT */
  flowWarnRatio: number
  flowCritRatio: number
  /** rated rack power (design limit per rack), kW */
  rackCapKw: number
  rackWarnPct: number
  cduWarnPct: number
  busWarnPct: number
  onDelayS: number
}

export const DEFAULT_ALARM_CFG: AlarmCfg = {
  gpuWarnC: 75,
  gpuCritC: 85,
  cpuWarnC: 80,
  cpuCritC: 90,
  flowWarnRatio: 1,
  flowCritRatio: 0.6,
  rackCapKw: 140,
  rackWarnPct: 90,
  cduWarnPct: 90,
  busWarnPct: 80,
  onDelayS: 2,
}

export interface Condition {
  id: string
  severity: Severity
  source: AlarmSource
  message: string
  location?: AlarmLocation
}

export interface Alarm extends Condition {
  raisedT: number
  ackT: number | null
  clearedT: number | null
}

export interface AlarmState {
  active: Alarm[]
  history: Alarm[]
  pending: Record<string, number>
}

export const newAlarmState = (): AlarmState => ({ active: [], history: [], pending: {} })

const TYPE = { 'hgx-b200': 'B200', 'hgx-b300': 'B300' } as const
const cduOf = (row: string) => ROW_ENDS.cdus.find((c) => `${c.pod}${c.row}` === row)!.id

/** Flow needed to carry the row's liquid heat at the design ΔT, L/min. */
export function requiredFlowLpm(qKw: number, cp: CoolingParams) {
  const fl = FLUIDS[cp.fluidId]
  return ((qKw * 1000) / (fl.cp * ASSUME.designDeltaTK) / fl.rho) * 60000
}

/** All alarm conditions present right now. */
export function conditions(sim: SimState, pw: PowerState, cp: CoolingParams, ep: ElecParams, cfg: AlarmCfg): Condition[] {
  const out: Condition[] = []
  const add = (c: Condition) => out.push(c)

  for (const r of sim.rows) {
    const cdu = { kind: 'cdu', id: cduOf(r.key) } as const
    /* GPUs / CPUs */
    for (const g of r.groups) {
      const name = `Row ${r.key} ${TYPE[g.type]}`
      const rack = RACKS.find((k) => `${k.pod}${k.row}` === r.key && k.items.some((i) => i.type === g.type))
      const loc = rack ? ({ kind: 'rack', id: rack.id } as const) : undefined
      if (g.unpowered) add({ id: `gpu-off:${r.key}:${g.type}`, severity: 'critical', source: 'GPU', message: `${name} servers have no power`, location: loc })
      else if (g.shutdown) add({ id: `gpu-off:${r.key}:${g.type}`, severity: 'critical', source: 'GPU', message: `${name} GPUs in thermal shutdown`, location: loc })
      if (g.caseC >= cfg.gpuWarnC)
        add({
          id: `gpu-temp:${r.key}:${g.type}`,
          severity: g.caseC >= cfg.gpuCritC ? 'critical' : 'warning',
          source: 'GPU',
          message: `${name} GPU case ${g.caseC.toFixed(1)} °C (≥ ${g.caseC >= cfg.gpuCritC ? cfg.gpuCritC : cfg.gpuWarnC} °C)${g.throttle < 0.98 && !g.shutdown ? `, throttled to ${(g.throttle * 100).toFixed(0)} %` : ''}`,
          location: loc,
        })
      if (g.cpuC >= cfg.cpuWarnC)
        add({
          id: `cpu-temp:${r.key}:${g.type}`,
          severity: g.cpuC >= cfg.cpuCritC ? 'critical' : 'warning',
          source: 'CPU',
          message: `${name} host CPU ${g.cpuC.toFixed(1)} °C (≥ ${g.cpuC >= cfg.cpuCritC ? cfg.cpuCritC : cfg.cpuWarnC} °C)`,
          location: loc,
        })
      if (g.capped) add({ id: `gpu-cap:${r.key}:${g.type}`, severity: 'warning', source: 'Electrical', message: `${name} GPUs power-capped (one power feed)`, location: loc })
    }

    /* coolant flow */
    const need = requiredFlowLpm(r.qLiquidKw, cp)
    if (r.flowLpm < 1 && r.qLiquidKw > 5) add({ id: `flow:${r.key}`, severity: 'critical', source: 'Coolant', message: `Row ${r.key}: NO coolant flow`, location: cdu })
    else if (need > 1) {
      const ratio = r.flowLpm / need
      if (ratio < cfg.flowWarnRatio)
        add({
          id: `flow:${r.key}`,
          severity: ratio < cfg.flowCritRatio ? 'critical' : 'warning',
          source: 'Coolant',
          message: `Row ${r.key}: flow ${r.flowLpm.toFixed(0)} L/min is ${(ratio * 100).toFixed(0)} % of the ${need.toFixed(0)} L/min needed for a ${ASSUME.designDeltaTK} K ΔT`,
          location: cdu,
        })
    }
    if (r.tS > cp.tcsSupplySetC + 2 && r.flowLpm > 1)
      add({ id: `setpoint:${r.key}`, severity: 'warning', source: 'Coolant', message: `Row ${r.key}: TCS supply ${r.tS.toFixed(1)} °C, setpoint ${cp.tcsSupplySetC} °C not held`, location: cdu })

    /* CDU capacity */
    const util = (r.qLiquidKw / cp.cduCapacityKw) * 100
    if (util >= cfg.cduWarnPct)
      add({
        id: `cdu:${r.key}`,
        severity: util > 100 ? 'critical' : 'warning',
        source: 'CDU',
        message: `${cduOf(r.key)} at ${util.toFixed(0)} % of its ${cp.cduCapacityKw} kW rating${util > 100 ? ': CAPACITY EXCEEDED' : ''}`,
        location: cdu,
      })

    /* pumps */
    r.pumps.forEach((pump, i) => {
      if (pump.available) return
      const other = r.pumps[1 - i]
      const n = i === 0 ? 'A' : 'B'
      add({
        id: `pump:${r.key}:${n}`,
        severity: other.running ? 'warning' : 'critical',
        source: 'Pump',
        message: `${cduOf(r.key)} pump ${n} failed${r.lowLevelTrip ? ' (low-level trip)' : ''}${other.running ? `; pump ${i === 0 ? 'B' : 'A'} carrying the loop, no redundancy` : '; NO standby'}`,
        location: cdu,
      })
    })

    /* leak + expansion tank */
    if (r.leakDetected)
      add({
        id: `leak:${r.key}`,
        severity: 'critical',
        source: 'Leak',
        message: `Row ${r.key}: coolant leak detected under rack ${r.leakRackId?.slice(3) ?? '?'} (${r.leakedL.toFixed(1)} L lost)`,
        location: r.leakRackId ? { kind: 'rack', id: r.leakRackId } : cdu,
      })
    const lvl = tankLevel(r)
    if (lvl < DYN.tankLowLevel)
      add({
        id: `tank:${r.key}`,
        severity: r.lowLevelTrip ? 'critical' : 'warning',
        source: 'Leak',
        message: `${cduOf(r.key)} expansion tank ${(lvl * 100).toFixed(0)} %${r.lowLevelTrip ? ': LOW-LOW, pumps stopped' : ': low'}`,
        location: cdu,
      })
  }

  /* rack power (aggregated per row so one event doesn't flood the list) */
  const warnKw = (cfg.rackCapKw * cfg.rackWarnPct) / 100
  const byRow: Record<string, { n: number; max: number; id: string }> = {}
  for (const k of RACKS) {
    const rp = pw.racks[k.id]
    if (!rp) continue
    const kw = rp.kw[0] + rp.kw[1]
    if (kw < warnKw) continue
    const key = `${k.pod}${k.row}`
    const e = (byRow[key] ??= { n: 0, max: 0, id: k.id })
    e.n++
    if (kw > e.max) {
      e.max = kw
      e.id = k.id
    }
  }
  for (const [row, e] of Object.entries(byRow))
    add({
      id: `rack-power:${row}`,
      severity: e.max >= cfg.rackCapKw ? 'critical' : 'warning',
      source: 'Rack power',
      message: `Row ${row}: ${e.n} rack${e.n > 1 ? 's' : ''} ≥ ${cfg.rackWarnPct} % of the ${cfg.rackCapKw} kW rack rating (max ${e.max.toFixed(1)} kW, ${e.id.slice(3)})${e.max >= cfg.rackCapKw ? ': OVER CAPACITY' : ''}`,
      location: { kind: 'rack', id: e.id },
    })

  /* electrical */
  for (const sd of pw.sides) {
    const S = sd.side
    if (sd.ups === 'off') add({ id: `ups:${S}`, severity: 'critical', source: 'Electrical', message: `UPS-${S} output lost: side ${S} dead`, location: { kind: 'power', equip: 'ups', side: S } })
    else if (sd.ups === 'battery')
      add({
        id: `ups:${S}`,
        severity: (sd.runtimeMin ?? 99) < 5 ? 'critical' : 'warning',
        source: 'Electrical',
        message: `UPS-${S} on battery: ${(sd.soc * 100).toFixed(0)} %, ${sd.runtimeMin?.toFixed(1)} min left`,
        location: { kind: 'power', equip: 'ups', side: S },
      })
    else if (sd.ups === 'bypass') add({ id: `ups:${S}`, severity: 'warning', source: 'Electrical', message: `UPS-${S} on static bypass: load unprotected`, location: { kind: 'power', equip: 'ups', side: S } })
    if (sd.upsLoadFrac > 1)
      add({ id: `ups-ovl:${S}`, severity: 'critical', source: 'Electrical', message: `UPS-${S} overloaded at ${(sd.upsLoadFrac * 100).toFixed(0)} %`, location: { kind: 'power', equip: 'ups', side: S } })
    if (sd.gen === 'failed') add({ id: `gen:${S}`, severity: 'critical', source: 'Electrical', message: `Generator ${S} failed`, location: { kind: 'power', equip: 'gen', side: S } })
    if (!sd.utilityOk) add({ id: `util:${S}`, severity: 'warning', source: 'Electrical', message: `Utility ${S} lost: ${sd.source === 'gen' ? 'on generator' : 'no source'}`, location: { kind: 'power', equip: 'lv', side: S } })
  }
  for (const b of pw.buses) {
    const m = (b.amps / ep.buswayRatingA) * 100
    if (b.tripped) add({ id: `bus:${b.key}`, severity: 'critical', source: 'Electrical', message: `Busway ${b.row}-${b.side} breaker TRIPPED`, location: { kind: 'power', equip: 'busway', side: b.side, row: b.row } })
    else if (m >= cfg.busWarnPct)
      add({
        id: `bus:${b.key}`,
        severity: m > 100 ? 'critical' : 'warning',
        source: 'Electrical',
        message: `Busway ${b.row}-${b.side} at ${m.toFixed(0)} % of ${ep.buswayRatingA} A${m > 100 ? ': breaker timing to trip' : ''}`,
        location: { kind: 'power', equip: 'busway', side: b.side, row: b.row },
      })
  }
  for (const [row, s] of Object.entries(pw.supply)) {
    if (s.feeds === 1) add({ id: `feed:${row}`, severity: 'warning', source: 'Electrical', message: `Row ${row} on ONE power feed: A/B redundancy lost`, location: { kind: 'cdu', id: cduOf(row) } })
  }
  return out
}

/** Advance the alarm state machine. Returns newly raised / escalated alarms. */
export function updateAlarms(st: AlarmState, conds: Condition[], t: number, cfg: AlarmCfg, events?: SimEvent[]) {
  const now = new Map(conds.map((c) => [c.id, c]))
  const raised: Alarm[] = []
  // pending → active after the on-delay
  for (const c of conds) {
    const a = st.active.find((x) => x.id === c.id)
    if (a) {
      const escalated = a.severity === 'warning' && c.severity === 'critical'
      Object.assign(a, { message: c.message, location: c.location, clearedT: null })
      if (escalated) {
        a.severity = 'critical'
        a.ackT = null
        raised.push(a)
      } else if (a.clearedT === null) a.severity = c.severity
      continue
    }
    st.pending[c.id] ??= t
    if (t - st.pending[c.id] >= cfg.onDelayS) {
      delete st.pending[c.id]
      const al: Alarm = { ...c, raisedT: t, ackT: null, clearedT: null }
      st.active.push(al)
      raised.push(al)
    }
  }
  for (const id of Object.keys(st.pending)) if (!now.has(id)) delete st.pending[id]
  // clear
  for (const a of [...st.active]) {
    if (now.has(a.id)) continue
    if (a.clearedT === null) a.clearedT = t
    if (a.ackT !== null) retire(st, a)
  }
  for (const a of raised) events?.push({ t, level: a.severity, msg: `ALARM ${a.severity === 'critical' ? 'CRITICAL' : 'WARNING'}: ${a.message}` })
  return raised
}

function retire(st: AlarmState, a: Alarm) {
  st.active = st.active.filter((x) => x !== a)
  st.history.unshift(a)
  if (st.history.length > 100) st.history.length = 100
}

export function ackAlarm(st: AlarmState, id: string, t: number) {
  const a = st.active.find((x) => x.id === id)
  if (!a || a.ackT !== null) return
  a.ackT = t
  if (a.clearedT !== null) retire(st, a)
}

export function ackAll(st: AlarmState, t: number) {
  for (const a of [...st.active]) ackAlarm(st, a.id, t)
}

/** Effective GPU utilisation, %: demand × clock fraction, 0 for shut-down GPUs. */
export function gpuUtilPct(sim: SimState) {
  let n = 0
  let u = 0
  for (const r of sim.rows)
    for (const g of r.groups) {
      n += g.gpus
      if (!g.shutdown && !g.unpowered) u += g.gpus * (g.powerW / g.nominalW)
    }
  return n ? (u / n) * 100 : 0
}

