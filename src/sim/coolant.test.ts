import { describe, expect, it } from 'vitest'
import { deltaTForFlow, flowLpmForHeat, FLUIDS, heatKwForFlow, massFlowKgS } from './coolant'

const water = { ...FLUIDS.water, rho: 997, cp: 4180 }

describe('Q = ṁ·cp·ΔT', () => {
  it('100 kW at ΔT 10 K needs 2.392 kg/s of water', () => {
    expect(massFlowKgS(100_000, 4180, 10)).toBeCloseTo(2.3923, 3)
  })
  it('converts to ≈144 L/min', () => {
    expect(flowLpmForHeat(100, 10, water)).toBeCloseTo(143.97, 1)
  })
  it('halving flow doubles ΔT', () => {
    const lpm = flowLpmForHeat(100, 10, water)
    expect(deltaTForFlow(100, lpm / 2, water)).toBeCloseTo(20, 6)
  })
  it('heatKwForFlow is the inverse of flowLpmForHeat', () => {
    const lpm = flowLpmForHeat(87.5, 8, FLUIDS.pg25)
    expect(heatKwForFlow(lpm, 8, FLUIDS.pg25)).toBeCloseTo(87.5, 6)
  })
  it('PG25 needs more flow than water for the same duty', () => {
    expect(flowLpmForHeat(100, 10, FLUIDS.pg25)).toBeGreaterThan(flowLpmForHeat(100, 10, FLUIDS.water))
  })
  it('zero flow → infinite ΔT; zero ΔT → infinite flow', () => {
    expect(deltaTForFlow(10, 0, water)).toBe(Infinity)
    expect(flowLpmForHeat(10, 0, water)).toBe(Infinity)
  })
})
