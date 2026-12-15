import { describe, expect, it } from 'vitest'
import { DEFAULT_COOLING, computeCooling, type CoolingParams } from './cooling'
import { initSim, resetGpus, stepSim, type SimState } from './thermal'

const P = (o: Partial<CoolingParams> = {}): CoolingParams => ({ ...DEFAULT_COOLING, ...o })
function run(s: SimState, p: CoolingParams, seconds: number, each?: (s: SimState) => void) {
  const n = Math.round(seconds / 0.05)
  for (let i = 0; i < n; i++) {
    stepSim(s, p)
    each?.(s)
  }
}
const row = (s: SimState, k = '1A') => s.rows.find((r) => r.key === k)!

describe('transient model', () => {
  it('stays at the Stage 3 steady state when nothing changes', () => {
    const p = P()
    const s = initSim(p)
    const r0 = { ...row(s) }
    const g0 = row(s).groups[0].caseC
    run(s, p, 600)
    expect(Math.abs(row(s).tS - r0.tS)).toBeLessThan(0.05)
    expect(Math.abs(row(s).tR - r0.tR)).toBeLessThan(0.05)
    expect(Math.abs(row(s).groups[0].caseC - g0)).toBeLessThan(0.05)
    expect(Math.abs(row(s).qHxKw - row(s).qLiquidKw)).toBeLessThan(1)
  })

  it('duty pump trip: flow dips, standby starts after the delay, temperatures recover', () => {
    const s = initSim(P())
    const tR0 = row(s).tR
    const flow0 = row(s).flowLpm
    let minFlow = Infinity
    let maxTR = 0
    let maxCase = 0
    const case0 = row(s).groups[0].caseC
    run(s, P({ pumpAvail: [false, true] }), 120, (x) => {
      minFlow = Math.min(minFlow, row(x).flowLpm)
      maxTR = Math.max(maxTR, row(x).tR)
      maxCase = Math.max(maxCase, row(x).groups[0].caseC)
    })
    expect(minFlow).toBeLessThan(flow0 * 0.2)
    // the loop's coolant inventory buffers the return temperature; the GPUs see the real spike
    expect(maxTR).toBeGreaterThan(tR0 + 0.5)
    expect(maxCase).toBeGreaterThan(case0 + 3)
    expect(row(s).pumps[1].running).toBe(true)
    expect(row(s).flowLpm).toBeCloseTo(flow0, 0)
    run(s, P({ pumpAvail: [false, true] }), 600)
    expect(Math.abs(row(s).tR - tR0)).toBeLessThan(0.3)
    expect(s.events.some((e) => e.msg.includes('standby pump B started'))).toBe(true)
  })

  it('both pumps lost: GPUs throttle, then shut down; reset clears the latch', () => {
    const p = P({ pumpAvail: [false, false] })
    const s = initSim(P())
    let throttled = false
    run(s, p, 180, (x) => {
      if (row(x).groups[0].throttle < 0.9) throttled = true
    })
    expect(throttled).toBe(true)
    // the hottest GPUs shut down first; that removes ranks from the pod's job, which stalls the rest
    const down = () => s.rows.flatMap((r) => r.groups).filter((g) => g.shutdown)
    expect(down().length).toBeGreaterThan(0)
    expect(s.jobs.every((j) => j.state === 'stalled')).toBe(true)
    expect(s.events.some((e) => e.level === 'critical' && e.msg.includes('thermal shutdown'))).toBe(true)
    resetGpus(s)
    expect(down().length).toBe(0)
  })

  it('setpoint step: the PI valve brings supply temperature to the new setpoint', () => {
    const s = initSim(P())
    const p = P({ tcsSupplySetC: 33 })
    run(s, p, 900)
    expect(row(s).tS).toBeCloseTo(33, 0)
    expect(Math.abs(row(s).tS - computeCooling(p).byRow['1A'].tSupply)).toBeLessThan(0.3)
  })

  it('load step: return temperature responds with thermal lag, then settles at the steady value', () => {
    const s = initSim(P({ itLoadPct: 50 }))
    const p = P({ itLoadPct: 100 })
    const tR0 = row(s).tR
    const target = computeCooling(p).byRow['1A'].tReturn
    run(s, p, 1)
    expect(row(s).tR - tR0).toBeLessThan((target - tR0) * 0.5)
    run(s, p, 900)
    expect(Math.abs(row(s).tR - target)).toBeLessThan(0.3)
  })
})
