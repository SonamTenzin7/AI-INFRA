import { useAppStore } from '../store/useAppStore'
import { computeCooling, type CoolingParams, type CoolingState } from './cooling'

let cache: { p: CoolingParams; s: CoolingState } | null = null

/** Cooling state for the current parameters; computed once per parameter change and shared. */
export function coolingFor(p: CoolingParams): CoolingState {
  if (!cache || cache.p !== p) cache = { p, s: computeCooling(p) }
  return cache.s
}

export function useCooling(): CoolingState {
  return coolingFor(useAppStore((s) => s.cooling))
}
