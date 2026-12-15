import { layoutEpoch } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { computeCooling, type CoolingParams, type CoolingState } from './cooling'
import { liveCooling, useSim } from './engine'

let cache: { p: CoolingParams; epoch: number; s: CoolingState } | null = null

/** Steady-state solution for the current parameters (where the transient will settle). */
export function coolingFor(p: CoolingParams): CoolingState {
  if (!cache || cache.p !== p || cache.epoch !== layoutEpoch()) cache = { p, epoch: layoutEpoch(), s: computeCooling(p) }
  return cache.s
}

export function useSteadyCooling(): CoolingState {
  return coolingFor(useAppStore((s) => s.cooling))
}

/** Live values from the transient simulation, in the same shape as the steady state. */
export function useCooling(): CoolingState {
  const p = useAppStore((s) => s.cooling)
  const snap = useSim((s) => s.snap)
  return liveCooling(coolingFor(p), snap, p)
}
