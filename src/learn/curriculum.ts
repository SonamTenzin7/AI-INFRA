import type { LearnProgress } from '../store/useAppStore'
import { MODULES_A } from './modulesA'
import { MODULES_B } from './modulesB'
import { PASS_MARK, type Ctx, type Module } from './types'

export const MODULES: Module[] = [...MODULES_A, ...MODULES_B]

/**
 * Gating. The 3D environment is never locked; only the advanced exercises are:
 *  - a module's challenge and assignment open once its knowledge check scores ≥ 80 %;
 *  - module n+1 opens once module n is complete (quiz passed, challenge done, assignment correct).
 */
export const quizPassed = (p: LearnProgress, m: Module) => (p.quiz[m.id] ?? 0) >= PASS_MARK
export const exercisesOpen = quizPassed
export const moduleComplete = (p: LearnProgress, m: Module) => quizPassed(p, m) && !!p.challenge[m.id] && !!p.assignment[m.id]
export const moduleUnlocked = (p: LearnProgress, m: Module) => {
  const i = MODULES.indexOf(m)
  return i <= 0 || moduleComplete(p, MODULES[i - 1])
}
export const moduleStatus = (p: LearnProgress, m: Module): 'locked' | 'open' | 'done' =>
  moduleComplete(p, m) ? 'done' : moduleUnlocked(p, m) ? 'open' : 'locked'
export const assignmentCorrect = (m: Module, x: number) => Number.isFinite(x) && Math.abs(x - m.assignment.answer) <= m.assignment.tol + 1e-9

/** Steps latch in order: advance past every consecutive step whose test now passes. */
export function advanceSteps(m: Module, done: number, c: Ctx): number {
  const steps = m.challenge.steps
  while (done < steps.length && steps[done].test(c)) done++
  return done
}
