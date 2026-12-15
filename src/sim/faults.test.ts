import { describe, expect, it } from 'vitest'
import { DEFAULT_ALARM_CFG, conditions } from './alarms'
import { DEFAULT_COOLING, type CoolingParams } from './cooling'
import { NO_FAULTS, faultActive, FAULTS, rackFlowFactor, type FaultParams } from './faults'
import { DEFAULT_ELEC, initPower, stepPower, type ElecParams, type PowerState } from './power'
import { initSim, resetGpus, stepSim, syncFaults, type SimState } from './thermal'

/** Coupled power + thermal run, stepped exactly like the engine. */
function world(cp: Partial<CoolingParams> = {}, ep: Partial<ElecParams> = {}) {
  const w = {
    cp: { ...DEFAULT_COOLING, ...cp },
    ep: { ...DEFAULT_ELEC, ...ep },
    f: NO_FAULTS as FaultParams,
    sim: null as unknown as SimState,
    pw: null as unknown as PowerState,
  }
  w.sim = initSim(w.cp)
  w.pw = initPower()
  stepPower(w.pw, w.sim, w.cp, w.ep, 0)
  return w
}
type W = ReturnType<typeof world>
function run(w: W, seconds: number, each?: () => void) {
  for (let i = 0; i < Math.round(seconds / 0.05); i++) {
    syncFaults(w.sim, w.f)
    stepPower(w.pw, w.sim, w.cp, w.ep, 0.05)
    stepSim(w.sim, w.cp, 0.05, w.pw.supply, w.f)
    each?.()
  }
}
const row = (w: W, k: string) => w.sim.rows.find((r) => r.key === k)!
const alarms = (w: W) => conditions(w.sim, w.pw, w.cp, w.ep, DEFAULT_ALARM_CFG)
const alarm = (w: W, id: string) => alarms(w).find((a) => a.id === id)
const groupWith = (w: W, item: string) => w.sim.rows.flatMap((r) => r.groups).find((g) => g.items.includes(item))!

describe('fault lab', () => {
  it('catalogue: ten faults, each with all six briefing sections', () => {
    expect(FAULTS.map((f) => f.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const f of FAULTS) for (const k of ['why', 'affected', 'response', 'diagnose', 'prevent'] as const) expect(f[k].length).toBeGreaterThan(0)
    for (const f of FAULTS) expect(faultActive(f.id, NO_FAULTS, DEFAULT_COOLING, DEFAULT_ELEC)).toBe(false)
  })

  it('no faults: coupled model stays at steady state with no alarms', () => {
    const w = world()
    const t0 = row(w, '2A').groups[0].caseC
    run(w, 120)
    expect(Math.abs(row(w, '2A').groups[0].caseC - t0)).toBeLessThan(0.1)
    expect(Math.abs(w.sim.plant.tSup - w.cp.fwsSupplyC)).toBeLessThan(0.1)
    expect(alarms(w)).toEqual([])
  })

  it('1 pump: both pumps of one CDU trip → only that row loses flow', () => {
    const w = world()
    w.f = { ...NO_FAULTS, pumpTrip: { '1A': [true, true] } }
    run(w, 20)
    expect(row(w, '1A').flowLpm).toBeLessThan(1)
    expect(row(w, '1B').flowLpm).toBeGreaterThan(1000)
    expect(alarm(w, 'pump:1A:A')?.severity).toBe('critical')
  })

  it('3 block: blocked CDU strainer cuts row flow and raises strainer Δp', () => {
    const w = world()
    const f0 = row(w, '1A').flowLpm
    w.f = { ...NO_FAULTS, blockCdu: { '1A': 0.8 } }
    run(w, 20)
    expect(row(w, '1A').flowLpm).toBeLessThan(f0 * 0.75)
    expect(alarm(w, 'strainer:1A')).toBeDefined()
  })

  it('3 block: a restricted rack hose heats that rack only; row flow barely changes', () => {
    expect(rackFlowFactor(0)).toBe(1)
    expect(rackFlowFactor(0.9)).toBeLessThan(0.25)
    const w = world()
    const f0 = row(w, '2A').flowLpm
    w.f = { ...NO_FAULTS, blockRack: { 'P2-A03': 0.9 } }
    run(w, 120)
    const r = row(w, '2A')
    const hot = r.groups.find((g) => g.rackId === 'P2-A03')!
    const ref = r.groups.find((g) => g.rackId === 'P2-A01')!
    expect(Math.abs(r.flowLpm - f0) / f0).toBeLessThan(0.02)
    expect(hot.caseC - ref.caseC).toBeGreaterThan(10)
  })

  it('4 gpu-hot: one server with a degraded cold plate runs far hotter than its rack neighbours', () => {
    const w = world()
    w.f = { ...NO_FAULTS, gpuHot: { 'P1-A03-S2': 3 } }
    run(w, 120)
    const bad = groupWith(w, 'P1-A03-S2')
    const peer = groupWith(w, 'P1-A03-S1')
    expect(bad.items).toEqual(['P1-A03-S2'])
    expect(bad.caseC - peer.caseC).toBeGreaterThan(25)
    expect(bad.throttle).toBeLessThan(0.98)
    expect(alarm(w, 'gpu-temp:1A:hgx-b200')?.message).toContain('A03 U7')
  })

  it('5 cdu: valve stuck closed → no heat rejection, TCS supply climbs, valve alarm', () => {
    const w = world()
    const tS0 = row(w, '1B').tS
    w.f = { ...NO_FAULTS, cdu: { '1B': 'valve' } }
    run(w, 60)
    expect(row(w, '1B').qHxKw).toBeLessThan(1)
    expect(row(w, '1B').tS).toBeGreaterThan(tS0 + 5)
    expect(alarm(w, 'cdu-fault:1B')?.severity).toBe('critical')
  })

  it('5 cdu: fouling → valve saturates, setpoint lost', () => {
    const w = world()
    w.f = { ...NO_FAULTS, cdu: { '1A': 'fouling' } }
    run(w, 600)
    expect(row(w, '1A').valve).toBeGreaterThan(0.97)
    expect(row(w, '1A').tS).toBeGreaterThan(w.cp.tcsSupplySetC + 2)
  })

  it('6 chiller: on a hot day losing both chillers lets facility water drift up; on a cool day nothing happens', () => {
    const cool = world({ ambientC: 15 })
    cool.f = { ...NO_FAULTS, chillersFailed: 2 }
    run(cool, 300)
    expect(cool.sim.plant.tSup).toBeLessThan(cool.cp.fwsSupplyC + 0.3)

    const hot = world({ ambientC: 35 })
    run(hot, 60) // chillers carry the load
    expect(hot.sim.plant.qChKw).toBeGreaterThan(1000)
    expect(hot.sim.plant.tSup).toBeLessThan(hot.cp.fwsSupplyC + 0.3)
    const pue0 = hot.pw.totals.pue!
    hot.f = { ...NO_FAULTS, chillersFailed: 2 }
    run(hot, 1200)
    expect(hot.sim.plant.tSup).toBeGreaterThan(hot.cp.fwsSupplyC + 5)
    expect(alarm(hot, 'fws-temp')?.severity).toBe('critical')
    expect(alarm(hot, 'setpoint:2A')).toBeDefined()
    expect(hot.pw.totals.pue!).toBeLessThan(pue0) // compressors off: lower PUE, but heat is not being removed
  })

  it('7 ups: output failure kills side A; side B carries the load, pumps fail over', () => {
    const w = world()
    w.ep = { ...w.ep, upsOutputFail: [true, false] }
    run(w, 15)
    expect(w.pw.sides[0].ups).toBe('off')
    const busB = w.pw.buses.filter((b) => b.side === 'B')
    expect(busB.every((b) => b.amps > 1200)).toBe(true)
    expect(row(w, '1A').pumps[1].running).toBe(true)
    expect(row(w, '2A').groups.some((g) => g.capped)).toBe(true) // B300 on one feed
    expect(alarm(w, 'ups:A')?.severity).toBe('critical')
  })

  it('8 psu: 1 failed → warning; 2 on feed A failed on a B300 → capped; 4 failed → server off and job stalls', () => {
    const w = world()
    w.f = { ...NO_FAULTS, psuFailed: { 'P2-A02-S1': 1, 'P2-A02-S2': 2 } }
    run(w, 5)
    expect(alarm(w, 'psu:P2-A02-S1')?.severity).toBe('warning')
    expect(groupWith(w, 'P2-A02-S2').capped).toBe(true)
    expect(alarm(w, 'psu:P2-A02-S2')?.severity).toBe('critical')
    w.f = { ...NO_FAULTS, psuFailed: { 'P2-A02-S3': 4 } }
    run(w, 3)
    expect(groupWith(w, 'P2-A02-S3').unpowered).toBe(true)
    expect(w.sim.jobs.find((j) => j.pod === 2)!.state).toBe('stalled')
  })

  it('9 switch: a leaf failure stalls the pod job → IT power collapses; recovery restarts it', () => {
    const w = world()
    const it0 = w.pw.totals.itKw
    w.f = { ...NO_FAULTS, switchDown: ['leaf:1A'] }
    run(w, 10)
    expect(w.sim.jobs[0].state).toBe('stalled')
    expect(w.sim.jobs[1].state).toBe('running')
    // GPU power falls to the stall level; CPUs, memory, NICs and fans keep drawing
    expect(it0 - w.pw.totals.itKw).toBeGreaterThan(700)
    expect(alarm(w, 'net:leaf:1A')?.severity).toBe('critical')
    w.f = NO_FAULTS
    run(w, 5)
    expect(w.sim.jobs[0].state).toBe('restarting')
    run(w, 40)
    expect(w.sim.jobs[0].state).toBe('running')
    run(w, 10)
    expect(w.pw.totals.itKw).toBeGreaterThan(it0 * 0.98)
  })

  it('10 rack power: two unplanned servers push a B300 rack past its rating', () => {
    const w = world()
    const kw0 = w.pw.racks['P2-A01'].kw[0] + w.pw.racks['P2-A01'].kw[1]
    w.f = { ...NO_FAULTS, extraServers: { 'P2-A01': 2 } }
    run(w, 5)
    const kw = w.pw.racks['P2-A01'].kw[0] + w.pw.racks['P2-A01'].kw[1]
    expect(kw - kw0).toBeGreaterThan(28)
    expect(kw).toBeGreaterThan(DEFAULT_ALARM_CFG.rackCapKw)
    expect(alarm(w, 'rack-power:2A')?.severity).toBe('critical')
    w.f = NO_FAULTS
    run(w, 1)
    expect(w.pw.racks['P2-A01'].kw[0] + w.pw.racks['P2-A01'].kw[1]).toBeCloseTo(kw0, 0)
  })

  it('recovery: clearing a GPU fault and resetting returns to normal', () => {
    const w = world()
    w.f = { ...NO_FAULTS, gpuHot: { 'P1-B02-S1': 20 } }
    run(w, 120)
    expect(groupWith(w, 'P1-B02-S1').shutdown).toBe(true)
    w.f = NO_FAULTS
    resetGpus(w.sim)
    run(w, 200)
    expect(w.sim.jobs[0].state).toBe('running')
    expect(alarms(w)).toEqual([])
  })
})
