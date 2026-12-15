import { useSim } from '../sim/engine'
import { DEFAULT_ELEC } from '../sim/power'
import { useAppStore } from '../store/useAppStore'
import { coolingOf, designErrors, hallSpecOf, type FacilityDesign } from './design'

/** Re-initialise the live simulation for the hall now installed (faults cleared, steady state). */
function restart() {
  const app = useAppStore.getState()
  app.clearFaults()
  app.setCooling({ leakRackId: null })
  const sim = useSim.getState()
  sim.settle()
  sim.recoverAll()
  sim.setRunning(true)
}

/** Build the design in the 3D hall: racks, CDU and plant settings, electrical sizing. */
export function buildInHall(d: FacilityDesign) {
  if (designErrors(d).length) return false
  const app = useAppStore.getState()
  app.resetView()
  app.pullItem(null)
  app.setHall(hallSpecOf(d), d.name)
  app.setCooling(coolingOf(d))
  app.setElec({ ...DEFAULT_ELEC, ...d.elec })
  restart()
  return true
}

/** Put back the hall as originally built (the curriculum's reference hall). */
export function restoreReferenceHall() {
  const app = useAppStore.getState()
  app.resetView()
  app.setHall(null)
  app.resetCooling()
  app.resetElec()
  restart()
}
