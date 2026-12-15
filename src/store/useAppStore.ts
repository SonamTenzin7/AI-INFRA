import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { HALL_SHOT, RACK_BY_ID, REFERENCE_HALL as REFERENCE_SPEC, ROW_ENDS, racksFromSpec, setRacks, shotForCdu, shotForItem, shotForRack, type CameraShot, type HallSpec } from '../data/layout'
import { STARTER_DESIGN, type FacilityDesign } from '../design/design'
import type { ScenarioResult } from '../design/suite'
import { DEFAULT_COOLING, type CoolingParams } from '../sim/cooling'
import type { Probe } from '../sim/probe'
import { DEFAULT_ELEC, type ElecParams } from '../sim/power'
import { DEFAULT_ALARM_CFG, type AlarmCfg } from '../sim/alarms'
import { NO_FAULTS, type FaultParams } from '../sim/faults'

export type CameraMode = 'orbit' | 'walk'
export type LeftTab = 'explore' | 'learn' | 'cooling' | 'power' | 'faults'

/** Curriculum progress (Stage 8). Keys are module ids. */
export interface LearnProgress {
  /** best knowledge-check score, 0–1 */
  quiz: Record<string, number>
  challenge: Record<string, boolean>
  assignment: Record<string, boolean>
  /** learner's written answers to the assignment reflection */
  notes: Record<string, string>
}
export const NO_PROGRESS: LearnProgress = { quiz: {}, challenge: {}, assignment: {}, notes: {} }
export type DashTab = 'overview' | 'rows' | 'racks' | 'alarms'

export interface Bookmark {
  key: string
  context: string
}

interface AppState {
  cameraMode: CameraMode
  walkLocked: boolean
  showLabels: boolean

  selectedRackId: string | null
  doorOpen: boolean
  pulledItemId: string | null
  chassisOpen: boolean

  inspectKey: string | null
  inspectContext: string | null
  /** point in the cooling loop being inspected (pipes, plates) */
  probe: Probe | null

  selectedCduId: string | null
  cduOpen: boolean

  cooling: CoolingParams
  elec: ElecParams
  alarmCfg: AlarmCfg
  /** injected faults (Stage 7 fault lab) */
  faults: FaultParams
  learn: LearnProgress
  learnModule: string | null
  /** design project (Stage 9): the draft being edited */
  design: FacilityDesign
  designOpen: boolean
  /** hall currently built in 3D and simulated: null = the reference hall */
  hallSpec: HallSpec | null
  /** design name of the built hall */
  hallName: string | null
  /** bumps when the built hall changes; scene parts that read the layout remount on it */
  hallVersion: number
  /** last simulation test-suite run, stamped with the design it ran on */
  designResults: { stamp: string; at: string; results: ScenarioResult[] } | null
  designPassed: boolean
  /** GPU architecture explorer (modal) */
  gpuOpen: boolean
  gpuPick: string | null
  gpuSeen: string[]
  leftTab: LeftTab
  dashOpen: boolean
  dashTab: DashTab

  hover: string | null
  shot: (CameraShot & { n: number }) | null

  bookmarks: Bookmark[]

  setCameraMode: (m: CameraMode) => void
  setWalkLocked: (v: boolean) => void
  toggleLabels: () => void
  setHover: (h: string | null) => void
  flyTo: (shot: CameraShot) => void

  selectRack: (id: string) => void
  toggleDoor: () => void
  pullItem: (id: string | null) => void
  setChassisOpen: (v: boolean) => void
  inspect: (key: string, context?: string | null, probe?: Probe | null) => void
  selectCdu: (id: string) => void
  toggleCduDoor: () => void
  setCooling: (p: Partial<CoolingParams>) => void
  resetCooling: () => void
  setElec: (p: Partial<ElecParams>) => void
  resetElec: () => void
  setLeftTab: (t: LeftTab) => void
  setAlarmCfg: (p: Partial<AlarmCfg>) => void
  resetAlarmCfg: () => void
  setFaults: (f: Partial<FaultParams>) => void
  clearFaults: () => void
  setLearn: (fn: (p: LearnProgress) => LearnProgress) => void
  resetLearn: () => void
  openModule: (id: string | null) => void
  setDesign: (fn: (d: FacilityDesign) => FacilityDesign) => void
  openDesign: (v: boolean) => void
  setHall: (spec: HallSpec | null, name?: string | null) => void
  setDesignResults: (r: AppState['designResults']) => void
  setDesignPassed: (v: boolean) => void
  openGpu: (v: boolean) => void
  pickGpu: (key: string | null) => void
  openDash: (tab?: DashTab | null) => void
  closeDash: () => void
  back: () => void
  resetView: () => void
  toggleBookmark: (b: Bookmark) => void
}

let shotN = 0

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      cameraMode: 'orbit',
      walkLocked: false,
      showLabels: true,
      selectedRackId: null,
      doorOpen: false,
      pulledItemId: null,
      chassisOpen: false,
      inspectKey: 'white-space',
      inspectContext: null,
      probe: null,
      selectedCduId: null,
      cduOpen: false,
      cooling: DEFAULT_COOLING,
      elec: DEFAULT_ELEC,
      alarmCfg: DEFAULT_ALARM_CFG,
      faults: NO_FAULTS,
      learn: NO_PROGRESS,
      learnModule: null,
      design: STARTER_DESIGN,
      designOpen: false,
      hallSpec: null,
      hallName: null,
      hallVersion: 0,
      designResults: null,
      designPassed: false,
      gpuOpen: false,
      gpuPick: null,
      gpuSeen: [],
      dashOpen: false,
      dashTab: 'overview',
      leftTab: 'explore',
      hover: null,
      shot: null,
      bookmarks: [],

      setCameraMode: (cameraMode) => set({ cameraMode, hover: null }),
      setWalkLocked: (walkLocked) => set({ walkLocked }),
      toggleLabels: () => set((s) => ({ showLabels: !s.showLabels })),
      setHover: (hover) => (get().hover === hover ? undefined : set({ hover })),
      flyTo: (shot) => set({ shot: { ...shot, n: ++shotN } }),

      selectRack: (id) => {
        const rack = RACK_BY_ID.get(id)
        if (!rack) return
        set({
          selectedRackId: id,
          selectedCduId: null,
          cduOpen: false,
          probe: null,
          doorOpen: false,
          pulledItemId: null,
          chassisOpen: false,
          inspectKey: 'rack',
          inspectContext: `Rack ${rack.label} · Pod ${rack.pod}`,
        })
        if (get().cameraMode === 'orbit') get().flyTo(shotForRack(rack))
      },

      toggleDoor: () => {
        const { doorOpen, selectedRackId } = get()
        if (!selectedRackId) return
        set({
          doorOpen: !doorOpen,
          pulledItemId: doorOpen ? null : get().pulledItemId,
          chassisOpen: false,
          inspectKey: 'rack-door',
          inspectContext: null,
        })
      },

      pullItem: (id) => {
        const { selectedRackId, cameraMode } = get()
        const rack = selectedRackId ? RACK_BY_ID.get(selectedRackId) : undefined
        if (!rack) return
        if (id === null) {
          set({ pulledItemId: null, chassisOpen: false, inspectKey: 'rack', inspectContext: `Rack ${rack.label}`, probe: null })
          if (cameraMode === 'orbit') get().flyTo(shotForRack(rack))
          return
        }
        const item = rack.items.find((i) => i.id === id)
        if (!item) return
        set({
          doorOpen: true,
          pulledItemId: id,
          chassisOpen: false,
          inspectKey: item.type,
          inspectContext: `${rack.label} · U${item.u}–U${item.u + item.height - 1}`,
          probe: null,
        })
        if (cameraMode === 'orbit') get().flyTo(shotForItem(rack, item, false))
      },

      setChassisOpen: (v) => {
        const { selectedRackId, pulledItemId, cameraMode } = get()
        const rack = selectedRackId ? RACK_BY_ID.get(selectedRackId) : undefined
        const item = rack?.items.find((i) => i.id === pulledItemId)
        if (!rack || !item) return
        set({ chassisOpen: v })
        if (cameraMode === 'orbit') get().flyTo(shotForItem(rack, item, v))
      },

      inspect: (key, context = null, probe = null) => set({ inspectKey: key, inspectContext: context, probe }),

      selectCdu: (id) => {
        const end = ROW_ENDS.cdus.find((c) => c.id === id)
        if (!end) return
        set({
          selectedCduId: id,
          cduOpen: false,
          selectedRackId: null,
          doorOpen: false,
          pulledItemId: null,
          chassisOpen: false,
          inspectKey: 'cdu',
          inspectContext: id,
          probe: { kind: 'cdu', row: `${end.pod}${end.row}` },
        })
        if (get().cameraMode === 'orbit') get().flyTo(shotForCdu(end, false))
      },

      toggleCduDoor: () => {
        const { selectedCduId, cduOpen, cameraMode } = get()
        const end = ROW_ENDS.cdus.find((c) => c.id === selectedCduId)
        if (!end) return
        set({ cduOpen: !cduOpen })
        if (cameraMode === 'orbit') get().flyTo(shotForCdu(end, !cduOpen))
      },

      setCooling: (p) => set((s) => ({ cooling: { ...s.cooling, ...p } })),
      resetCooling: () => set({ cooling: DEFAULT_COOLING }),
      setElec: (p) => set((s) => ({ elec: { ...s.elec, ...p } })),
      resetElec: () => set({ elec: DEFAULT_ELEC }),
      setAlarmCfg: (p) => set((s) => ({ alarmCfg: { ...s.alarmCfg, ...p } })),
      resetAlarmCfg: () => set({ alarmCfg: DEFAULT_ALARM_CFG }),
      setFaults: (f) => set((s) => ({ faults: { ...s.faults, ...f } })),
      clearFaults: () => set({ faults: NO_FAULTS }),
      setLearn: (fn) => set((s) => ({ learn: fn(s.learn) })),
      resetLearn: () => set({ learn: NO_PROGRESS, gpuSeen: [] }),
      openModule: (learnModule) => set({ learnModule }),
      setDesign: (fn) => set((s) => ({ design: fn(s.design) })),
      openDesign: (designOpen) => set({ designOpen }),
      setHall: (spec, name = null) => {
        setRacks(racksFromSpec(spec ?? REFERENCE_SPEC))
        set((s) => ({ hallSpec: spec, hallName: spec ? name : null, hallVersion: s.hallVersion + 1 }))
      },
      setDesignResults: (designResults) => set({ designResults }),
      setDesignPassed: (designPassed) => set({ designPassed }),
      openGpu: (gpuOpen) => set({ gpuOpen }),
      pickGpu: (gpuPick) => set((s) => ({ gpuPick, gpuSeen: gpuPick && !s.gpuSeen.includes(gpuPick) ? [...s.gpuSeen, gpuPick] : s.gpuSeen })),
      openDash: (tab = null) => set((s) => ({ dashOpen: true, dashTab: tab ?? s.dashTab })),
      closeDash: () => set({ dashOpen: false }),
      setLeftTab: (leftTab) => set({ leftTab }),

      back: () => {
        const s = get()
        if (s.chassisOpen) return s.setChassisOpen(false)
        if (s.pulledItemId) return s.pullItem(null)
        if (s.doorOpen) return set({ doorOpen: false })
        if (s.cduOpen) return s.toggleCduDoor()
        if (s.selectedRackId || s.selectedCduId) return s.resetView()
      },

      resetView: () => {
        set({
          selectedRackId: null,
          selectedCduId: null,
          cduOpen: false,
          doorOpen: false,
          pulledItemId: null,
          chassisOpen: false,
          inspectKey: 'white-space',
          inspectContext: null,
          probe: null,
        })
        if (get().cameraMode === 'orbit') get().flyTo(HALL_SHOT)
      },

      toggleBookmark: (b) =>
        set((s) => {
          const exists = s.bookmarks.some((x) => x.key === b.key && x.context === b.context)
          return {
            bookmarks: exists
              ? s.bookmarks.filter((x) => !(x.key === b.key && x.context === b.context))
              : [...s.bookmarks, b],
          }
        }),
    }),
    {
      name: 'aidc-sim',
      version: 2,
      // merge persisted cooling params over defaults so new fields get default values
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>
        // rebuild a saved design hall before the simulation engine initialises from the layout
        if (p.hallSpec) {
          try {
            setRacks(racksFromSpec(p.hallSpec))
          } catch {
            p.hallSpec = null
          }
        }
        const design = p.design ? { ...STARTER_DESIGN, ...p.design, cooling: { ...STARTER_DESIGN.cooling, ...p.design.cooling }, elec: { ...STARTER_DESIGN.elec, ...p.design.elec } } : STARTER_DESIGN
        return {
          ...current, ...p, design, cooling: { ...DEFAULT_COOLING, ...(p.cooling ?? {}) }, elec: { ...DEFAULT_ELEC, ...(p.elec ?? {}) }, alarmCfg: { ...DEFAULT_ALARM_CFG, ...(p.alarmCfg ?? {}) }, faults: { ...NO_FAULTS, ...(p.faults ?? {}) }, learn: { ...NO_PROGRESS, ...(p.learn ?? {}) } }
      },
      partialize: (s) => ({ bookmarks: s.bookmarks, showLabels: s.showLabels, cooling: s.cooling, elec: s.elec, alarmCfg: s.alarmCfg, faults: s.faults, learn: s.learn, learnModule: s.learnModule, design: s.design, hallSpec: s.hallSpec, hallName: s.hallName, designResults: s.designResults, designPassed: s.designPassed, gpuSeen: s.gpuSeen, dashOpen: s.dashOpen }),
    },
  ),
)

// Dev-only handle for automated UI checks.
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __app: typeof useAppStore }).__app = useAppStore
