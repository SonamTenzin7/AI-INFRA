import { RACK_BY_ID } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { Annunciator } from './Annunciator'
import { FAULTS, faultActive } from '../sim/faults'

export function TopBar() {
  const rackId = useAppStore((s) => s.selectedRackId)
  const pulled = useAppStore((s) => s.pulledItemId)
  const open = useAppStore((s) => s.chassisOpen)
  const mode = useAppStore((s) => s.cameraMode)
  const setMode = useAppStore((s) => s.setCameraMode)
  const resetView = useAppStore((s) => s.resetView)
  const pullItem = useAppStore((s) => s.pullItem)
  const setChassisOpen = useAppStore((s) => s.setChassisOpen)

  const cduId = useAppStore((s) => s.selectedCduId)
  const cduOpen = useAppStore((s) => s.cduOpen)
  const rack = rackId ? RACK_BY_ID.get(rackId) : undefined
  const item = rack?.items.find((i) => i.id === pulled)
  const crumbs: { label: string; go?: () => void }[] = [{ label: 'Data hall', go: resetView }]
  if (rack) {
    crumbs.push({ label: `Pod ${rack.pod}` })
    crumbs.push({ label: `Rack ${rack.label}`, go: () => pullItem(null) })
  }
  if (item) crumbs.push({ label: `U${item.u} ${item.type === 'hgx-b300' ? 'HGX B300' : 'HGX B200'}`, go: () => setChassisOpen(false) })
  if (open) crumbs.push({ label: 'Chassis open' })
  if (cduId) crumbs.push({ label: cduId }, ...(cduOpen ? [{ label: 'Door open' }] : []))

  return (
    <div className="panel absolute z-20 top-3 right-3 left-3 flex h-11 items-center gap-4 px-4">
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-semibold tracking-wide text-slate-100">AI DATA CENTRE</span>
        <span className="text-xs text-slate-500">Engineering Simulator</span>
      </div>
      <div className="h-5 w-px bg-white/10" />
      <nav className="flex min-w-0 items-center gap-1.5 text-xs">
        {crumbs.map((c, i) => (
          <span key={i} className="flex items-center gap-1.5">
            {i > 0 && <span className="text-slate-600">›</span>}
            {c.go && i < crumbs.length - 1 ? (
              <button className="text-cyan-300 hover:underline" onClick={c.go}>
                {c.label}
              </button>
            ) : (
              <span className="text-slate-300">{c.label}</span>
            )}
          </span>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-1.5">
        <LearnButton />
        <DesignButton />
        <FaultLabButton />
        <Annunciator />
        <div className="mx-2 h-5 w-px bg-white/10" />
        <span className="panel-h mr-1">Camera</span>
        <button className={`btn ${mode === 'orbit' ? 'btn-on' : ''}`} onClick={() => setMode('orbit')}>
          Orbit
        </button>
        <button className={`btn ${mode === 'walk' ? 'btn-on' : ''}`} onClick={() => setMode('walk')}>
          Walk (first-person)
        </button>
      </div>
    </div>
  )
}

function FaultLabButton() {
  const tab = useAppStore((s) => s.leftTab)
  const setTab = useAppStore((s) => s.setLeftTab)
  const n = useAppStore((s) => FAULTS.filter((f) => faultActive(f.id, s.faults, s.cooling, s.elec)).length)
  const on = tab === 'faults'
  return (
    <button
      className={`btn whitespace-nowrap ${n ? 'border-red-400/50 bg-red-500/15 text-red-100' : on ? 'btn-on' : ''}`}
      title="Fault laboratory: inject faults and practise diagnosis"
      onClick={() => setTab(on ? 'explore' : 'faults')}
    >
      ⚠ Fault lab{n ? ` · ${n} active` : ''}
    </button>
  )
}

function LearnButton() {
  const tab = useAppStore((s) => s.leftTab)
  const setTab = useAppStore((s) => s.setLeftTab)
  const on = tab === 'learn'
  return (
    <button className={`btn whitespace-nowrap ${on ? 'btn-on' : ''}`} title="Curriculum: 12 modules with demos, calculators, checks and challenges" onClick={() => setTab(on ? 'explore' : 'learn')}>
      🎓 Learn
    </button>
  )
}

function DesignButton() {
  const open = useAppStore((s) => s.designOpen)
  const setOpen = useAppStore((s) => s.openDesign)
  const hallName = useAppStore((s) => s.hallName)
  return (
    <button
      className={`btn whitespace-nowrap ${open ? 'btn-on' : ''}`}
      title={hallName ? `Design project · the hall shows your design “${hallName}”` : 'Design project: design a mixed B200/B300 facility, simulate it and export a report'}
      onClick={() => setOpen(!open)}
    >
      📐 Design{hallName ? ' · built' : ''}
    </button>
  )
}
