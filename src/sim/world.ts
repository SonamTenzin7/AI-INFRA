import { conditions, type AlarmCfg, type Condition } from './alarms'
import type { CoolingParams } from './cooling'
import { NO_FAULTS, type FaultParams } from './faults'
import { initPower, stepPower, type ElecParams, type PowerState } from './power'
import { DYN, initSim, stepSim, syncFaults, type SimState } from './thermal'

/**
 * A headless copy of the coupled simulation (thermal + power + faults), stepped exactly like the
 * live engine but independent of it. Used by the design studio's test suite and by unit tests.
 */
export interface World {
  cp: CoolingParams
  ep: ElecParams
  f: FaultParams
  sim: SimState
  pw: PowerState
}

export function makeWorld(cp: CoolingParams, ep: ElecParams, f: FaultParams = NO_FAULTS): World {
  const w: World = { cp, ep, f, sim: initSim(cp), pw: initPower() }
  syncFaults(w.sim, f)
  stepPower(w.pw, w.sim, cp, ep, 0)
  return w
}

/** Advance by `seconds`; `each` is called after every step. */
export function stepWorld(w: World, seconds: number, each?: (w: World) => void) {
  const n = Math.round(seconds / DYN.stepS)
  for (let i = 0; i < n; i++) {
    syncFaults(w.sim, w.f)
    stepPower(w.pw, w.sim, w.cp, w.ep, DYN.stepS)
    stepSim(w.sim, w.cp, DYN.stepS, w.pw.supply, w.f)
    each?.(w)
  }
}

export const worldAlarms = (w: World, cfg: AlarmCfg): Condition[] => conditions(w.sim, w.pw, w.cp, w.ep, cfg)
export const worldGroups = (w: World) => w.sim.rows.flatMap((r) => r.groups)
export const worldGpuMax = (w: World) => Math.max(...worldGroups(w).map((g) => g.caseC))
