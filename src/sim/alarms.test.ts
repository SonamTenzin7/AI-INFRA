import { describe, expect, it } from 'vitest'
import { ackAlarm, conditions, DEFAULT_ALARM_CFG, gpuUtilPct, newAlarmState, requiredFlowLpm, updateAlarms, type AlarmCfg, type Condition } from './alarms'
import { DEFAULT_COOLING, type CoolingParams } from './cooling'
import { DEFAULT_ELEC, initPower, stepPower, type ElecParams } from './power'
import { DYN, initSim, stepSim, tankLevel } from './thermal'

function world(cp: Partial<CoolingParams> = {}, ep: Partial<ElecParams> = {}, cfg: Partial<AlarmCfg> = {}) {
  const c = { ...DEFAULT_COOLING, ...cp }
  const e = { ...DEFAULT_ELEC, ...ep }
  const a = { ...DEFAULT_ALARM_CFG, ...cfg }
  const sim = initSim(c)
  const pw = initPower()
  stepPower(pw, sim, c, e, 0)
  const st = newAlarmState()
  const run = (seconds: number, over: { c?: Partial<CoolingParams>; e?: Partial<ElecParams> } = {}) => {
    const cc = { ...c, ...over.c }
    const ee = { ...e, ...over.e }
    for (let i = 0; i < Math.round(seconds / DYN.stepS); i++) {
      stepPower(pw, sim, cc, ee, DYN.stepS)
      stepSim(sim, cc, DYN.stepS, pw.supply)
      if (i % 5 === 0) updateAlarms(st, conditions(sim, pw, cc, ee, a), sim.t, a)
    }
  }
  return { c, e, a, sim, pw, st, run }
}

const cond = (id: string, severity: Condition['severity'] = 'warning'): Condition => ({ id, severity, source: 'GPU', message: id })

describe('alarm state machine', () => {
  it('on-delay, ack, clear, escalation', () => {
    const st = newAlarmState()
    const cfg = DEFAULT_ALARM_CFG
    updateAlarms(st, [cond('x')], 0, cfg)
    expect(st.active).toHaveLength(0) // still pending
    updateAlarms(st, [], 1, cfg)
    updateAlarms(st, [cond('x')], 1.5, cfg)
    updateAlarms(st, [cond('x')], 3.0, cfg)
    expect(st.active).toHaveLength(0) // pending restarted when it cleared at t=1
    updateAlarms(st, [cond('x')], 3.6, cfg)
    expect(st.active).toHaveLength(1)
    ackAlarm(st, 'x', 4)
    expect(st.active[0].ackT).toBe(4)
    updateAlarms(st, [cond('x', 'critical')], 5, cfg)
    expect(st.active[0].severity).toBe('critical')
    expect(st.active[0].ackT).toBeNull() // escalation re-annunciates
    updateAlarms(st, [], 6, cfg)
    expect(st.active[0].clearedT).toBe(6) // cleared but unacknowledged: still listed
    ackAlarm(st, 'x', 7)
    expect(st.active).toHaveLength(0)
    expect(st.history).toHaveLength(1)
  })
})

describe('alarm conditions from the simulation', () => {
  it('healthy plant at default settings raises no alarms', () => {
    const w = world()
    w.run(10)
    expect(w.st.active).toEqual([])
    expect(gpuUtilPct(w.sim)).toBeCloseTo(100, 0)
  })

  it('required flow matches Q = ṁ·cp·ΔT', () => {
    // 750 kW of heat in PG25 (cp 3930, ρ 1020) at 10 K ≈ 1123 L/min
    expect(requiredFlowLpm(750, DEFAULT_COOLING)).toBeCloseTo(1122.6, 0)
  })

  it('GPU threshold is configurable', () => {
    const w = world({}, {}, { gpuWarnC: 50 })
    w.run(5)
    expect(w.st.active.some((a) => a.id.startsWith('gpu-temp') && a.severity === 'warning')).toBe(true)
  })

  it('pump A trip: warning while standby runs; both pumps: critical pump + no-flow + GPU alarms', () => {
    const w = world()
    w.run(10, { c: { pumpAvail: [false, true] } })
    const pumpA = w.st.active.find((a) => a.id === 'pump:1A:A')!
    expect(pumpA.severity).toBe('warning')
    w.run(120, { c: { pumpAvail: [false, false] } })
    const ids = w.st.active.map((a) => `${a.id}/${a.severity}`)
    expect(ids).toContain('pump:1A:A/critical')
    expect(ids).toContain('flow:1A/critical')
    expect(ids.some((x) => x.startsWith('gpu-temp:1A') && x.endsWith('critical'))).toBe(true)
  })

  it('CDU warning near rating, critical when exceeded; rack power alarms at 120 % IT load', () => {
    const near = world({ itLoadPct: 120 })
    near.run(5)
    // 1000 kW CDUs at 120 % load: B200 rows ≈ 88 % (no alarm), B300 rows ≈ 92 % (warning)
    expect(near.st.active.filter((a) => a.id.startsWith('cdu:')).map((a) => `${a.id}/${a.severity}`).sort()).toEqual(['cdu:2A/warning', 'cdu:2B/warning'])
    const w = world({ itLoadPct: 120, cduCapacityKw: 800 })
    w.run(5)
    const cdu = w.st.active.filter((a) => a.id.startsWith('cdu:'))
    expect(cdu.length).toBe(4)
    expect(cdu.every((a) => a.severity === 'critical')).toBe(true)
    const rp = w.st.active.filter((a) => a.id.startsWith('rack-power:'))
    expect(rp.some((a) => a.severity === 'critical')).toBe(true) // B300 racks ≈ 145 kW > 140 kW
  })

  it('leak: detection rope alarms, tank level falls, low-low level stops the pumps', () => {
    const w = world()
    const lvl0 = tankLevel(w.sim.rows[0])
    w.run(20, { c: { leakRackId: 'P1-A03', leakLpm: 20 } })
    expect(w.st.active.some((a) => a.id === 'leak:1A' && a.severity === 'critical')).toBe(true)
    expect(tankLevel(w.sim.rows[0])).toBeLessThan(lvl0)
    // 60 L tank from 70 % to 10 % = 36 L at 20 L/min ≈ 108 s
    w.run(120, { c: { leakRackId: 'P1-A03', leakLpm: 20 } })
    const r = w.sim.rows[0]
    expect(r.lowLevelTrip).toBe(true)
    expect(r.flowLpm).toBeLessThan(5)
    expect(w.st.active.find((a) => a.id === 'tank:1A')?.severity).toBe('critical')
    // other rows unaffected
    expect(w.sim.rows[1].leakDetected).toBe(false)
  })

  it('CPU node starts at a plausible steady temperature and heats up without flow', () => {
    const w = world()
    const g = w.sim.rows[0].groups[0]
    const c0 = g.cpuC
    expect(c0).toBeGreaterThan(40)
    expect(c0).toBeLessThan(75)
    w.run(60)
    expect(g.cpuC).toBeCloseTo(c0, 0)
    w.run(60, { c: { pumpAvail: [false, false] } })
    expect(g.cpuC).toBeGreaterThan(c0 + 5)
  })
})
