import { useEffect } from 'react'
import { useSim } from '../sim/engine'
import { useAppStore } from '../store/useAppStore'
import { useGoTo } from './Dashboard'

/** Top-bar alarm summary: counts by severity, flashing while anything is unacknowledged. */
export function Annunciator() {
  const active = useSim((s) => s.snap.alarms.active)
  const dashOpen = useAppStore((s) => s.dashOpen)
  const openDash = useAppStore((s) => s.openDash)
  const close = useAppStore((s) => s.closeDash)
  const live = active.filter((a) => a.clearedT === null)
  const crit = live.filter((a) => a.severity === 'critical').length
  const warn = live.filter((a) => a.severity === 'warning').length
  const unackCrit = active.some((a) => a.ackT === null && a.severity === 'critical')
  const unackWarn = active.some((a) => a.ackT === null && a.severity === 'warning')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
      if (e.key === 'g' || e.key === 'G') {
        const s = useAppStore.getState()
        if (s.cameraMode === 'walk' && s.walkLocked) return
        if (s.dashOpen) s.closeDash()
        else s.openDash()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="flex items-center gap-1.5">
      <button className={`btn ${dashOpen ? 'btn-on' : ''}`} title="Engineering dashboard (G)" onClick={() => (dashOpen ? close() : openDash('overview'))}>
        Dashboard
      </button>
      <button
        title="Alarms"
        onClick={() => openDash('alarms')}
        className={`flex items-center gap-2 rounded border px-2 py-1 text-xs ${
          crit ? 'border-red-400/60 bg-red-500/15' : warn ? 'border-amber-400/60 bg-amber-400/10' : 'border-white/10 bg-white/5'
        } ${unackCrit || unackWarn ? 'alarm-flash' : ''}`}
      >
        <span className={crit ? 'text-red-200' : 'text-slate-500'}>⛔ {crit}</span>
        <span className={warn ? 'text-amber-200' : 'text-slate-500'}>⚠ {warn}</span>
        {!crit && !warn && <span className="text-emerald-300">No alarms</span>}
      </button>
    </div>
  )
}

/** Newest unacknowledged critical alarm, shown over the 3D view when the dashboard is closed. */
export function AlarmBanner() {
  const active = useSim((s) => s.snap.alarms.active)
  const dashOpen = useAppStore((s) => s.dashOpen)
  const ack = useSim((s) => s.ack)
  const goTo = useGoTo()
  const a = active.filter((x) => x.ackT === null && x.severity === 'critical' && x.clearedT === null).sort((x, y) => y.raisedT - x.raisedT)[0]
  if (!a || dashOpen) return null
  const more = active.filter((x) => x.ackT === null).length - 1
  return (
    <div className="alarm-flash absolute top-17 left-1/2 z-30 flex max-w-[560px] -translate-x-1/2 items-center gap-2 rounded border border-red-400/60 bg-red-950/90 px-3 py-1.5 text-xs text-red-50 shadow-xl">
      <span className="shrink-0 font-semibold whitespace-nowrap">⛔ CRITICAL</span>
      <span className="min-w-0 truncate">{a.message}</span>
      {more > 0 && <span className="shrink-0 text-red-200/70">+{more}</span>}
      {a.location && (
        <button className="btn shrink-0 px-1.5 py-0.5 text-[10px] whitespace-nowrap" onClick={() => goTo(a.location)}>
          Go to
        </button>
      )}
      <button className="btn shrink-0 px-1.5 py-0.5 text-[10px]" onClick={() => ack(a.id)}>
        Ack
      </button>
    </div>
  )
}
