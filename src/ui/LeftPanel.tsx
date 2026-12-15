import { KB } from '../data/knowledge'
import { useAppStore } from '../store/useAppStore'
import { TEMP_GRADIENT_CSS } from '../scene/flow'
import { CoolingPanel } from './CoolingPanel'
import { PowerPanel } from './PowerPanel'
import { FaultLab } from './FaultLab'
import { Learn } from './Learn'

const LEGEND = [
  ['#6b7078', 'Power busway (glows with load; red = tripped)'],
  ['#c9a227', 'Fibre tray'],
  ['#3fb6a8', 'HGX B200 server'],
  ['#d9a441', 'HGX B300 server'],
]

const STAGES: [string, boolean][] = [
  ['1 · Environment & cameras', true],
  ['2 · Racks & GPU servers', true],
  ['3 · Liquid-cooling architecture', true],
  ['4 · Thermal / coolant simulation', true],
  ['5 · Electrical infrastructure', true],
  ['6 · Engineering dashboard', true],
  ['7 · Fault laboratory', true],
  ['8 · Curriculum & assessments', true],
  ['9 · Facility design challenge', false],
]

export function LeftPanel() {
  const mode = useAppStore((s) => s.cameraMode)
  const showLabels = useAppStore((s) => s.showLabels)
  const toggleLabels = useAppStore((s) => s.toggleLabels)
  const resetView = useAppStore((s) => s.resetView)
  const back = useAppStore((s) => s.back)
  const bookmarks = useAppStore((s) => s.bookmarks)
  const inspect = useAppStore((s) => s.inspect)
  const toggleBookmark = useAppStore((s) => s.toggleBookmark)
  const tab = useAppStore((s) => s.leftTab)
  const setTab = useAppStore((s) => s.setLeftTab)

  return (
    <div className={`panel absolute z-20 top-17 bottom-3 left-3 flex ${tab === 'learn' ? 'w-[420px]' : 'w-72'} flex-col gap-4 overflow-y-auto p-3 text-xs`}>
      <div className="flex gap-1 rounded border border-white/10 bg-black/20 p-0.5">
        {(['explore', 'learn', 'cooling', 'power', 'faults'] as const).map((t) => (
          <button
            key={t}
            className={`flex-1 rounded py-1 capitalize ${tab === t ? (t === 'faults' ? 'bg-red-500/15 text-red-100' : 'bg-cyan-400/15 text-cyan-100') : 'text-slate-400 hover:text-slate-200'}`}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === 'learn' ? (
        <Learn />
      ) : tab === 'faults' ? (
        <FaultLab />
      ) : tab === 'cooling' ? (
        <CoolingPanel />
      ) : tab === 'power' ? (
        <PowerPanel />
      ) : (
        <>
      <section className="flex flex-col gap-2">
        <h3 className="panel-h">View</h3>
        <div className="flex flex-wrap gap-1.5">
          <button className="btn" onClick={resetView}>
            Hall overview
          </button>
          <button className="btn" onClick={back}>
            ← Back
          </button>
          <button className={`btn ${showLabels ? 'btn-on' : ''}`} onClick={toggleLabels}>
            Labels
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="panel-h">Controls · {mode === 'orbit' ? 'Orbit' : 'Walk'}</h3>
        <ul className="space-y-0.5 text-slate-400">
          {mode === 'orbit' ? (
            <>
              <li><K>Left-drag</K> rotate · <K>Right-drag</K> pan</li>
              <li><K>Scroll</K> zoom · <K>W A S D</K>/<K>arrows</K> move</li>
              <li><K>Q</K>/<K>E</K> down/up · <K>Shift</K> faster</li>
              <li><K>Click</K> inspect · <K>Esc</K> back</li>
            </>
          ) : (
            <>
              <li><K>Mouse</K> look (after entering) · <K>W A S D</K> walk</li>
              <li><K>Shift</K> faster · <K>Click</K> crosshair target</li>
              <li><K>Esc</K> release mouse · <K>Backspace</K> back</li>
            </>
          )}
        </ul>
        <p className="text-slate-500">Click a rack → door → server → top cover to explore inside. Click a CDU (white cabinet at the row end) or any pipe to inspect the coolant. Click busways, rack PDUs or electrical-room equipment for live power values.</p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="panel-h">Legend</h3>
        <div className="flex items-center gap-2 text-slate-300">
          <span className="h-2 w-4 rounded-sm" style={{ background: TEMP_GRADIENT_CSS }} />
          Coolant pipes: colour = temperature
        </div>
        {LEGEND.map(([c, l]) => (
          <div key={l} className="flex items-center gap-2 text-slate-300">
            <span className="h-2 w-4 rounded-sm" style={{ background: c }} />
            {l}
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="panel-h">Bookmarks ({bookmarks.length})</h3>
        {bookmarks.length === 0 && <p className="text-slate-500">Use ☆ in the inspector to bookmark a component.</p>}
        {bookmarks.map((b) => (
          <div key={b.key + b.context} className="group flex items-start gap-1">
            <button className="flex-1 text-left text-slate-300 hover:text-cyan-200" onClick={() => inspect(b.key, b.context || null)}>
              ★ {KB[b.key]?.title ?? b.key}
              {b.context && <span className="block pl-3 text-[10px] text-slate-500">{b.context}</span>}
            </button>
            <button className="text-slate-600 opacity-0 group-hover:opacity-100 hover:text-red-300" onClick={() => toggleBookmark(b)}>
              ✕
            </button>
          </div>
        ))}
      </section>

        </>
      )}

      <section className="mt-auto flex flex-col gap-1">
        <h3 className="panel-h">Build status</h3>
        {STAGES.map(([s, done]) => (
          <div key={s} className={done ? 'text-emerald-300' : 'text-slate-600'}>
            {done ? '●' : '○'} {s}
          </div>
        ))}
      </section>
    </div>
  )
}

function K({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-white/15 bg-white/5 px-1 font-mono text-[10px] text-slate-200">{children}</kbd>
}
