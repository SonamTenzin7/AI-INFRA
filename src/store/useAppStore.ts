import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { HALL_SHOT, RACK_BY_ID, shotForItem, shotForRack, type CameraShot } from '../data/layout'

export type CameraMode = 'orbit' | 'walk'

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
  inspect: (key: string, context?: string | null) => void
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
          set({ pulledItemId: null, chassisOpen: false, inspectKey: 'rack', inspectContext: `Rack ${rack.label}` })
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

      inspect: (key, context = null) => set({ inspectKey: key, inspectContext: context }),

      back: () => {
        const s = get()
        if (s.chassisOpen) return s.setChassisOpen(false)
        if (s.pulledItemId) return s.pullItem(null)
        if (s.doorOpen) return set({ doorOpen: false })
        if (s.selectedRackId) return s.resetView()
      },

      resetView: () => {
        set({
          selectedRackId: null,
          doorOpen: false,
          pulledItemId: null,
          chassisOpen: false,
          inspectKey: 'white-space',
          inspectContext: null,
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
      partialize: (s) => ({ bookmarks: s.bookmarks, showLabels: s.showLabels }),
    },
  ),
)

// Dev-only handle for automated UI checks.
if (import.meta.env.DEV) (window as unknown as { __app: typeof useAppStore }).__app = useAppStore
