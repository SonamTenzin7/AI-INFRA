import { describe, expect, it } from 'vitest'
import { FLUIDS } from './coolant'
import { rackBudget } from './rack'
import type { RackItem } from '../data/layout'

const items: RackItem[] = [
  { id: 'a', type: 'hgx-b200', u: 3, height: 4 },
  { id: 'b', type: 'hgx-b300', u: 7, height: 4 },
  { id: 'c', type: 'mgmt-switch', u: 47, height: 1 },
]

describe('rackBudget', () => {
  const b = rackBudget(items, 10, FLUIDS.water)
  it('sums power and GPUs', () => {
    expect(b.powerKw).toBeCloseTo(14.3 + 15 + 0.15, 6)
    expect(b.gpuCount).toBe(16)
    expect(b.b200Servers).toBe(1)
    expect(b.b300Servers).toBe(1)
    expect(b.usedU).toBe(9)
  })
  it('splits heat between liquid and air', () => {
    expect(b.liquidHeatKw).toBeCloseTo((14.3 + 15) * 0.8, 6)
    expect(b.liquidHeatKw + b.airHeatKw).toBeCloseTo(b.heatKw, 6)
  })
  it('flow requirement is positive and finite', () => {
    expect(b.flowLpm).toBeGreaterThan(0)
    expect(Number.isFinite(b.flowLpm)).toBe(true)
  })
})
