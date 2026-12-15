import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  globalThis.localStorage ??= {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size
    },
  } as Storage
})

import { RACKS, RACK_BY_ID, REFERENCE_HALL, layoutEpoch, racksFromSpec, specOfRacks, withLayout } from '../data/layout'
import { runFor, useSim } from '../sim/engine'
import { useAppStore } from '../store/useAppStore'
import { buildInHall, restoreReferenceHall } from './build'
import { STARTER_DESIGN, designErrors, hallSpecOf, type FacilityDesign } from './design'
import { evaluateDesign } from './evaluate'
import { assumptions, buildReport, designStamp, risks } from './report'
import { SCENARIOS, requiredScenarios, runScenario } from './suite'

/** A design that meets the brief: warm-water operation lets the dry coolers carry the hot day. */
const GOOD: FacilityDesign = { ...STARTER_DESIGN, cooling: { ...STARTER_DESIGN.cooling, fwsSupplyC: 30, tcsSupplySetC: 35 } }

describe('hall layout', () => {
  it('the reference spec reproduces the hall as built (mixed racks P1-B04 and P2-A05)', () => {
    expect(RACKS).toHaveLength(32)
    expect(RACK_BY_ID.get('P1-B04')!.kind).toBe('mixed')
    expect(RACK_BY_ID.get('P2-A05')!.kind).toBe('mixed')
    expect(RACK_BY_ID.get('P2-A05')!.items.filter((i) => i.type === 'hgx-b200')).toHaveLength(4)
    expect(specOfRacks()).toEqual(REFERENCE_HALL)
    expect(hallSpecOf(STARTER_DESIGN)).toEqual(REFERENCE_HALL)
  })

  it('withLayout swaps the hall for a calculation and restores it', () => {
    const e0 = layoutEpoch()
    const n = withLayout({ ...REFERENCE_HALL, '1A': [{ b200: 2, b300: 0 }] }, () => RACKS.length)
    expect(n).toBe(25)
    expect(RACKS).toHaveLength(32)
    expect(RACK_BY_ID.get('P1-A08')).toBeDefined()
    expect(layoutEpoch()).toBeGreaterThan(e0)
  })

  it('racks fill from the CDU end and keep one GPU type per server', () => {
    const r = racksFromSpec({ ...REFERENCE_HALL, '2B': [{ b200: 3, b300: 2 }] }).find((k) => k.id === 'P2-B01')!
    expect(r.items.filter((i) => i.type.startsWith('hgx')).map((i) => i.type)).toEqual(['hgx-b200', 'hgx-b200', 'hgx-b200', 'hgx-b300', 'hgx-b300'])
  })
})

describe('design evaluation', () => {
  it('validates impossible designs', () => {
    expect(designErrors(STARTER_DESIGN)).toEqual([])
    const bad = { ...STARTER_DESIGN, templates: [{ id: 't1', name: 'x', b200: 6, b300: 4 }, ...STARTER_DESIGN.templates.slice(1)], rows: { ...STARTER_DESIGN.rows, '2B': [] } }
    const e = designErrors(bad)
    expect(e.some((x) => x.includes('at most 8'))).toBe(true)
    expect(e.some((x) => x.includes('Row 2B'))).toBe(true)
    expect(evaluateDesign(bad).checks).toEqual([])
  })

  it('starter design: budgets add up and only the hot-day N−1 plant check fails', () => {
    const ev = evaluateDesign(STARTER_DESIGN)
    expect(ev.totals.gpus).toBe(2048)
    expect(ev.totals.b200Gpus).toBe(1024)
    expect(ev.rows.reduce((a, r) => a + r.gpus, 0)).toBe(2048)
    expect(Math.abs(ev.rows.reduce((a, r) => a + r.itKw, 0) - ev.totals.itKw)).toBeLessThan(1)
    expect(ev.totals.facilityKw).toBeGreaterThan(ev.totals.itKw)
    expect(ev.checks.filter((c) => c.status === 'fail').map((c) => c.id)).toEqual(['plant-n1'])
  })

  it('an undersized CDU and busway are caught', () => {
    const ev = evaluateDesign({ ...STARTER_DESIGN, cooling: { ...STARTER_DESIGN.cooling, cduCapacityKw: 600 }, elec: { ...STARTER_DESIGN.elec, buswayRatingA: 1000, upsModules: 3 } })
    const failed = ev.checks.filter((c) => c.status === 'fail').map((c) => c.id)
    expect(failed).toContain('cdu-cap')
    expect(failed).toContain('busway-2n')
    expect(failed).toContain('ups-2n')
  })

  it('fewer GPUs than the brief fails the brief check', () => {
    const small = { ...STARTER_DESIGN, rows: { '1A': ['t1'], '1B': ['t1'], '2A': ['t2'], '2B': ['t2'] } }
    const ev = evaluateDesign(small)
    expect(ev.checks.find((c) => c.id === 'gpus')!.status).toBe('fail')
    expect(ev.totals.racks).toBe(4)
  })
})

describe('simulation suite', () => {
  it('starter design fails only the design hot day', () => {
    const r = SCENARIOS.map((s) => runScenario(STARTER_DESIGN, s))
    expect(r.filter((x) => x.pass === false).map((x) => x.id)).toEqual(['design-day'])
    expect(r.find((x) => x.id === 'cdu-loss')!.pass).toBeNull()
  }, 60_000)

  it('the warm-water design meets the whole brief', () => {
    const ev = evaluateDesign(GOOD)
    expect(ev.checks.filter((c) => c.status === 'fail')).toEqual([])
    const r = SCENARIOS.map((s) => runScenario(GOOD, s))
    for (const id of requiredScenarios) expect(r.find((x) => x.id === id)!.pass, id).toBe(true)
  }, 60_000)

  it('an undersized design fails in simulation, not just on paper', () => {
    const d = { ...STARTER_DESIGN, cooling: { ...STARTER_DESIGN.cooling, cduCapacityKw: 600 } }
    expect(runScenario(d, SCENARIOS[0]).pass).toBe(false)
  }, 60_000)
})

describe('report', () => {
  it('contains every required section and the validation register', () => {
    const ev = evaluateDesign(GOOD)
    const res = SCENARIOS.map((s) => runScenario(GOOD, s))
    const html = buildReport(GOOD, ev, res, true)
    for (const h of ['Final configuration', 'Power budget', 'Thermal budget', 'Key calculations', 'Simulation results', 'Identified risks', 'Assumptions and items requiring validation']) expect(html).toContain(h)
    expect(html).toContain('Q = ṁ × c<sub>p</sub> × ΔT')
    expect(html).toContain('not</b> OEM-certified')
    expect(assumptions(GOOD).length).toBeGreaterThan(15)
    expect(risks(ev, res).some((r) => r.title.includes('Single CDU per row'))).toBe(true)
    expect(designStamp(GOOD)).not.toBe(designStamp(STARTER_DESIGN))
    expect(designStamp({ ...GOOD, name: 'renamed' })).toBe(designStamp(GOOD))
  }, 60_000)
})

describe('build in hall', () => {
  it('rebuilds the live hall and simulation from a design, and restores the reference', () => {
    const d: FacilityDesign = { ...GOOD, rows: { ...GOOD.rows, '2B': ['t2', 't2', 't2'] } }
    expect(buildInHall(d)).toBe(true)
    expect(RACKS).toHaveLength(27)
    expect(useAppStore.getState().cooling.fwsSupplyC).toBe(30)
    runFor(30)
    const snap = useSim.getState().snap
    expect(snap.rows.find((r) => r.key === '2B')!.groups.reduce((a, g) => a + g.servers, 0)).toBe(24)
    expect(snap.rows.every((r) => Math.abs(r.tS - 35) < 0.5)).toBe(true)
    restoreReferenceHall()
    expect(RACKS).toHaveLength(32)
    expect(useAppStore.getState().hallSpec).toBeNull()
    expect(useAppStore.getState().cooling.fwsSupplyC).toBe(25)
  })
})
