import { RACK_BY_ID } from '../data/layout'
import { restoreReferenceHall } from '../design/build'
import { useSim } from '../sim/engine'
import { useAppStore } from '../store/useAppStore'
import type { Act, Ctx } from './types'

const rackOfItem = (item: string) => item.replace(/-(S\d+|TOR|MGMT)$/, '')

/** Run demonstration / set-up steps against the real app and simulation. */
export function runActs(acts: Act[]) {
  const app = () => useAppStore.getState()
  const sim = useSim.getState()
  for (const a of acts) {
    switch (a.do) {
      case 'baseline':
        // lessons are written for the reference hall: put it back if a design is built
        if (app().hallSpec) restoreReferenceHall()
        app().resetCooling()
        app().resetElec()
        app().resetAlarmCfg()
        sim.recoverAll()
        sim.settle()
        sim.setRunning(true)
        break
      case 'hall':
        app().resetView()
        break
      case 'rack':
        app().selectRack(a.id)
        break
      case 'pull': {
        const rack = rackOfItem(a.item)
        if (app().selectedRackId !== rack && RACK_BY_ID.has(rack)) app().selectRack(rack)
        app().pullItem(a.item)
        break
      }
      case 'chassis':
        app().setChassisOpen(true)
        break
      case 'cdu':
        app().selectCdu(a.id)
        if (a.open) app().toggleCduDoor()
        break
      case 'inspect':
        app().inspect(a.key, a.ctx ?? null)
        break
      case 'cooling':
        app().setCooling(a.p)
        break
      case 'elec':
        app().setElec(a.p)
        break
      case 'faults':
        app().setFaults(a.p)
        break
      case 'alarmCfg':
        app().setAlarmCfg(a.p)
        break
      case 'ackAll':
        sim.ackAll()
        break
      case 'dash':
        if (a.tab === null) app().closeDash()
        else app().openDash(a.tab)
        break
      case 'speed':
        sim.setSpeed(a.x)
        break
      case 'gpu':
        app().openGpu(true)
        if (a.pick) app().pickGpu(a.pick)
        break
      case 'fly':
        app().flyTo({ pos: a.pos, target: a.target })
        break
    }
  }
}

/** Current challenge context from the live stores. */
export function liveCtx(): Ctx {
  const s = useAppStore.getState()
  return {
    snap: useSim.getState().snap,
    cp: s.cooling,
    ep: s.elec,
    f: s.faults,
    alarmCfg: s.alarmCfg,
    view: {
      selectedRackId: s.selectedRackId,
      pulledItemId: s.pulledItemId,
      chassisOpen: s.chassisOpen,
      doorOpen: s.doorOpen,
      inspectKey: s.inspectKey,
      selectedCduId: s.selectedCduId,
      cduOpen: s.cduOpen,
      gpuSeen: s.gpuSeen,
    },
  }
}
