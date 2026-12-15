import { useAppStore } from '../store/useAppStore'

export function WalkOverlay() {
  const mode = useAppStore((s) => s.cameraMode)
  const locked = useAppStore((s) => s.walkLocked)
  if (mode !== 'walk') return null
  if (locked)
    return (
      <div className="pointer-events-none fixed top-1/2 left-1/2 z-40 -translate-x-1/2 -translate-y-1/2">
        <div className="h-4 w-4 rounded-full border border-white/70" />
      </div>
    )
  return (
    <button
      id="walk-start"
      className="panel fixed top-1/2 left-1/2 z-40 -translate-x-1/2 -translate-y-1/2 px-5 py-3 text-sm text-slate-100 hover:bg-white/10"
    >
      Click to look around
      <span className="mt-1 block text-xs text-slate-400">WASD to walk · click on equipment to inspect · Esc to release</span>
    </button>
  )
}
