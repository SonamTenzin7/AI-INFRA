import { describe, expect, it, vi } from 'vitest'

// the app store persists to localStorage; give the node test run an in-memory one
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
import { KB } from '../data/knowledge'
import { RACK_BY_ID } from '../data/layout'
import { runFor } from '../sim/engine'
import { NO_PROGRESS, type LearnProgress } from '../store/useAppStore'
import { MODULES, advanceSteps, assignmentCorrect, moduleStatus, moduleUnlocked, exercisesOpen } from './curriculum'
import { itemType } from './helpers'
import { liveCtx, runActs } from './run'
import type { Act, Ctx, Module } from './types'

const NO_VIEW: Ctx['view'] = {
  selectedRackId: null,
  pulledItemId: null,
  chassisOpen: false,
  doorOpen: false,
  inspectKey: null,
  selectedCduId: null,
  cduOpen: false,
  gpuSeen: [],
}
const ctx = (view: Partial<Ctx['view']> = {}): Ctx => ({ ...liveCtx(), view: { ...NO_VIEW, ...view } })
const allActs = (m: Module): Act[] => [...m.demos.flatMap((d) => d.acts), ...(m.challenge.setup ?? []), ...(m.challenge.solution?.phases.flatMap((p) => p.acts) ?? [])]

describe('curriculum structure', () => {
  it('twelve modules in order, each with every part the spec requires', () => {
    expect(MODULES.map((m) => m.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(12)
    for (const m of MODULES) {
      expect(m.objectives.length, m.id).toBeGreaterThan(0)
      expect(m.lesson.length, m.id).toBeGreaterThanOrEqual(3)
      expect(m.examples.length, m.id).toBeGreaterThanOrEqual(2)
      expect(m.demos.length, m.id).toBeGreaterThanOrEqual(2)
      expect(m.calcs.length, m.id).toBeGreaterThanOrEqual(1)
      expect(m.quiz.length, m.id).toBe(5)
      expect(m.challenge.steps.length, m.id).toBeGreaterThan(0)
      expect(m.challenge.solution, m.id).toBeDefined()
      expect(m.assignment.solution.length, m.id).toBeGreaterThan(0)
    }
  })

  it('quiz answers point at real options', () => {
    for (const m of MODULES) for (const q of m.quiz) expect(q.answer >= 0 && q.answer < q.options.length, `${m.id}: ${q.q}`).toBe(true)
  })

  it('calculators produce finite values at their defaults', () => {
    for (const m of MODULES)
      for (const c of m.calcs) {
        const r = c.compute(Object.fromEntries(c.inputs.map((i) => [i.id, i.value])))
        expect(Number.isFinite(r.value), `${m.id}: ${c.title}`).toBe(true)
        for (const i of c.inputs) expect(i.value >= i.min && i.value <= i.max, `${m.id}: ${c.title} ${i.id}`).toBe(true)
      }
  })

  it('demos reference real racks, servers and knowledge entries', () => {
    for (const m of MODULES)
      for (const a of allActs(m)) {
        if (a.do === 'rack') expect(RACK_BY_ID.has(a.id), `${m.id} rack ${a.id}`).toBe(true)
        if (a.do === 'pull') expect(itemType(a.item), `${m.id} item ${a.item}`).toMatch(/^hgx-/)
        if (a.do === 'inspect') expect(KB[a.key], `${m.id} KB ${a.key}`).toBeDefined()
        if (a.do === 'gpu' && a.pick) expect(KB[a.pick], `${m.id} KB ${a.pick}`).toBeDefined()
        if (a.do === 'cooling' && a.p.leakRackId) expect(RACK_BY_ID.has(a.p.leakRackId)).toBe(true)
      }
  })

  it('assignment answers are accepted within tolerance and wrong ones rejected', () => {
    for (const m of MODULES) {
      expect(assignmentCorrect(m, m.assignment.answer), m.id).toBe(true)
      expect(assignmentCorrect(m, m.assignment.answer * 1.5 + 1), m.id).toBe(false)
    }
    expect(MODULES[0].assignment.answer).toBeCloseTo(1.2, 3)
    expect(MODULES[7].assignment.answer).toBeCloseTo(851.7, 0)
  })
})

describe('gating', () => {
  const pass = (p: LearnProgress, m: Module): LearnProgress => ({
    ...p,
    quiz: { ...p.quiz, [m.id]: 1 },
    challenge: { ...p.challenge, [m.id]: true },
    assignment: { ...p.assignment, [m.id]: true },
  })

  it('only module 1 is open at the start; exercises need the quiz', () => {
    expect(MODULES.map((m) => moduleStatus(NO_PROGRESS, m))).toEqual(['open', ...Array(11).fill('locked')])
    expect(exercisesOpen(NO_PROGRESS, MODULES[0])).toBe(false)
    expect(exercisesOpen({ ...NO_PROGRESS, quiz: { m1: 0.6 } }, MODULES[0])).toBe(false)
    expect(exercisesOpen({ ...NO_PROGRESS, quiz: { m1: 0.8 } }, MODULES[0])).toBe(true)
  })

  it('module n+1 unlocks only when module n is fully complete', () => {
    let p: LearnProgress = { ...NO_PROGRESS, quiz: { m1: 1 }, challenge: { m1: true } }
    expect(moduleUnlocked(p, MODULES[1])).toBe(false)
    p = pass(NO_PROGRESS, MODULES[0])
    expect(moduleStatus(p, MODULES[0])).toBe('done')
    expect(moduleStatus(p, MODULES[1])).toBe('open')
    expect(moduleStatus(p, MODULES[2])).toBe('locked')
    p = MODULES.reduce(pass, NO_PROGRESS)
    expect(MODULES.every((m) => moduleStatus(p, m) === 'done')).toBe(true)
  })
})

describe('challenges against the live simulation', () => {
  for (const m of MODULES) {
    it(`${m.n}. ${m.challenge.title}: not done at baseline, solved by the reference solution`, () => {
      runActs([{ do: 'baseline' }, ...(m.challenge.setup ?? [])])
      runFor(2)
      expect(advanceSteps(m, 0, ctx()), 'already complete at start').toBeLessThan(m.challenge.steps.length)

      const sol = m.challenge.solution!
      let done = 0
      let view: Partial<Ctx['view']> = {}
      for (const ph of sol.phases) {
        runActs(ph.acts)
        runFor(ph.runS)
        done = advanceSteps(m, done, ctx(view))
      }
      for (const v of sol.views ?? []) {
        view = { ...view, ...v }
        done = advanceSteps(m, done, ctx(view))
      }
      const c = ctx(view)
      const failing = m.challenge.steps.slice(done).map((s) => s.label)
      const r2a = c.snap.rows.find((r) => r.key === '2A')!
      const diag = `t=${c.snap.t.toFixed(0)} gpuMax=${Math.max(...c.snap.rows.flatMap((r) => r.groups.map((g) => g.caseC))).toFixed(1)} 2A ΔT=${(r2a.tR - r2a.tS).toFixed(2)} tS=${c.snap.rows.map((r) => r.tS.toFixed(1)).join('/')} plant=${c.snap.plant.tSup.toFixed(1)} alarms=${c.snap.alarms.active.map((a) => `${a.id}:${a.severity}`).join(',')}`
      expect(failing, diag).toEqual([])
    }, 60_000)
  }
})
