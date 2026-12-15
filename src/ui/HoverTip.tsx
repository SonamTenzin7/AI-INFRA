import { useEffect, useState } from 'react'
import { useAppStore } from '../store/useAppStore'

export function HoverTip() {
  const hover = useAppStore((s) => s.hover)
  const walk = useAppStore((s) => s.cameraMode === 'walk' && s.walkLocked)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  useEffect(() => {
    const m = (e: MouseEvent) => setPos({ x: e.clientX, y: e.clientY })
    window.addEventListener('pointermove', m)
    return () => window.removeEventListener('pointermove', m)
  }, [])
  if (!hover) return null
  const style = walk ? { left: '50%', top: '50%', transform: 'translate(-50%, 18px)' } : { left: pos.x + 14, top: pos.y + 14 }
  return (
    <div className="pointer-events-none fixed z-50 rounded border border-cyan-300/30 bg-slate-950/90 px-2 py-1 text-xs text-cyan-50 shadow-lg" style={style}>
      {hover}
    </div>
  )
}
