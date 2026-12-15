import { describe, expect, it } from 'vitest'
import { DEFAULT_COOLING, type CoolingParams } from './cooling'
import { amps3ph, DEFAULT_ELEC, gpuCapW, initPower, interp, PWR, serverKw, stepPower, tripTimeS, type ElecParams, type PowerState } from './power'
import { DYN, initSim, stepSim, type SimState } from './thermal'

function setup(cp: Partial<CoolingParams> = {}, ep: Partial<ElecParams> = {}) {
  const c = { ...DEFAULT_COOLING, ...cp }
  const e = { ...DEFAULT_ELEC, ...ep }
  const sim = initSim(c)
  const pw = initPower()
  stepPower(pw, sim, c, e, 0)
  return { c, e, sim, pw }
}

function run(sim: SimState, pw: PowerState, c: CoolingParams, e: ElecParams, seconds: number, each?: () => void) {
  const n = Math.round(seconds / DYN.stepS)
  for (let i = 0; i < n; i++) {
    stepPower(pw, sim, c, e, DYN.stepS)
    stepSim(sim, c, DYN.stepS, pw.supply)
    each?.()
  }
}

describe('electrical basics', () => {
  it('three-phase current: 1 MW at 415 V, PF 0.98 ≈ 1,420 A', () => {
    expect(amps3ph(1000)).toBeCloseTo(1419.6, 0)
  })
  it('breaker curve: no trip below pickup, faster at higher overload', () => {
    expect(tripTimeS(1.0)).toBe(Infinity)
    expect(tripTimeS(1.5)).toBeLessThan(tripTimeS(1.2))
    expect(tripTimeS(2)).toBeCloseTo(40, 5)
  })
  it('efficiency curves interpolate', () => {
    expect(interp(PWR.psuEffCurve, 0.5)).toBeCloseTo(0.96)
    expect(interp(PWR.upsEffCurve, 0.375)).toBeCloseTo(0.9575)
  })
  it('server input at 100 % equals the budget value', () => {
    expect(serverKw('hgx-b200', 100, 1000, false)).toBeCloseTo(14.3)
    expect(serverKw('hgx-b300', 100, 1100, false)).toBeCloseTo(15)
    expect(serverKw('hgx-b300', 100, 1100, true)).toBe(0)
  })
  it('single-feed PSU cap: none on two feeds, B300 limited below TDP on one feed at 100 %', () => {
    expect(gpuCapW('hgx-b300', 2, 100)).toBe(Infinity)
    expect(gpuCapW('hgx-b300', 1, 100)).toBeLessThan(1100)
    expect(gpuCapW('hgx-b300', 1, 60)).toBeGreaterThan(1100 * 0.6)
  })
})

describe('2N steady state', () => {
  it('splits IT load evenly between A and B, and PUE is plausible', () => {
    const { pw } = setup()
    const [a, b] = pw.sides
    expect(pw.totals.itKw).toBeGreaterThan(3700)
    expect(pw.totals.itKw).toBeLessThan(3900)
    expect(a.rppKw).toBeCloseTo(b.rppKw, 0) // IT shares evenly…
    expect(a.upsOutKw - b.upsOutKw).toBeCloseTo(a.pumpKw, 0) // …but the duty CDU pumps are all on side A
    expect(a.upsLoadFrac).toBeLessThan(0.5)
    expect(pw.totals.pue!).toBeGreaterThan(1.05)
    expect(pw.totals.pue!).toBeLessThan(1.3)
    // each busway carries about half its row
    for (const bus of pw.buses) expect(bus.amps).toBeGreaterThan(600)
    for (const bus of pw.buses) expect(bus.amps).toBeLessThan(750)
  })
})

describe('utility outage sequence', () => {
  it('UPS bridges, generator starts, ATS transfers, walk-in, retransfer', () => {
    const { c, e, sim, pw } = setup()
    const out = { ...e, utility: [false, true] as [boolean, boolean] }
    run(sim, pw, c, out, 1)
    expect(pw.sides[0].ups).toBe('battery')
    expect(pw.sides[0].battKw).toBeGreaterThan(1500)
    expect(pw.buses.every((b) => b.live)).toBe(true) // no break for the IT load
    run(sim, pw, c, out, PWR.detectS + PWR.genStartS + 1)
    expect(pw.sides[0].source).toBe('gen')
    expect(pw.sides[0].ups).toBe('online')
    run(sim, pw, c, out, PWR.walkInS + 1)
    expect(pw.sides[0].genKw).toBeGreaterThan(pw.sides[0].upsOutKw) // carries the load + recharge + mech
    expect(pw.sides[0].battKw).toBeLessThan(0) // recharging
    run(sim, pw, c, e, PWR.retransferS + 1)
    expect(pw.sides[0].source).toBe('utility')
    expect(sim.rows.every((r) => r.groups.every((g) => !g.shutdown))).toBe(true)
  })

  it('generator fails to start: battery runs down and side A drops; servers survive on feed B with a power cap', () => {
    const { c, e, sim, pw } = setup()
    const out = { ...e, utility: [false, true] as [boolean, boolean], genAvail: [false, true] as [boolean, boolean] }
    run(sim, pw, c, out, 5)
    const predictedMin = pw.sides[0].runtimeMin!
    expect(predictedMin).toBeGreaterThan(5)
    expect(predictedMin).toBeLessThan(30)
    let deadAt = -1
    run(sim, pw, c, out, predictedMin * 60 + 60, () => {
      if (deadAt < 0 && pw.sides[0].ups === 'off') deadAt = sim.t
    })
    expect(deadAt).toBeGreaterThan(0)
    // runtime estimate matches the actual discharge (± 5 %)
    expect(deadAt / 60).toBeGreaterThan(predictedMin * 0.95)
    expect(deadAt / 60).toBeLessThan(predictedMin * 1.05 + 0.1)
    // side B now carries everything
    const bB = pw.buses.find((b) => b.key === '2B:B')!
    expect(bB.amps).toBeGreaterThan(1250)
    expect(pw.sides[1].upsLoadFrac).toBeGreaterThan(0.7)
    expect(sim.rows.every((r) => r.groups.every((g) => !g.shutdown))).toBe(true)
    const b300 = sim.rows.find((r) => r.key === '2A')!.groups.find((g) => g.type === 'hgx-b300')!
    expect(b300.capped).toBe(true)
    expect(b300.powerW).toBeLessThan(1100)
  })

  it('undersized busway trips when it has to carry the whole row; that row goes dark', () => {
    const { c, e, sim, pw } = setup({}, { buswayRatingA: 1000 })
    const fail = { ...e, upsFault: [true, false] as [boolean, boolean], utility: [false, true] as [boolean, boolean], genAvail: [false, true] as [boolean, boolean] }
    run(sim, pw, c, fail, 300)
    const tripped = pw.buses.filter((b) => b.tripped)
    expect(tripped.length).toBeGreaterThan(0)
    expect(tripped.every((b) => b.side === 'B')).toBe(true)
    const row = sim.rows.find((r) => r.key === tripped[0].row)!
    expect(row.groups.every((g) => g.unpowered && g.shutdown)).toBe(true)
  })

  it('site outage with CDU pumps NOT on UPS: coolant flow stops until the generators pick up', () => {
    const { c, e, sim, pw } = setup({}, { pumpsOnUps: false })
    const out = { ...e, utility: [false, false] as [boolean, boolean] }
    let minFlow = Infinity
    run(sim, pw, c, out, 30, () => (minFlow = Math.min(minFlow, sim.rows[0].flowLpm)))
    expect(minFlow).toBeLessThan(50)
    expect(sim.rows[0].flowLpm).toBeGreaterThan(1000) // back after transfer
    // same outage with pumps on UPS: flow never drops
    const s2 = setup({}, { pumpsOnUps: true })
    let min2 = Infinity
    run(s2.sim, s2.pw, s2.c, { ...s2.e, utility: [false, false] }, 30, () => (min2 = Math.min(min2, s2.sim.rows[0].flowLpm)))
    expect(min2).toBeGreaterThan(1000)
  })
})
