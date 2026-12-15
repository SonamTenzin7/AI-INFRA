import { KB } from '../data/knowledge'
import { RACK_BY_ID } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { RackPanel } from './RackPanel'
import { ServerPanel } from './ServerPanel'
import { SpecCard } from './SpecCard'
import { CduPanel } from './CduPanel'
import { ProbeCard } from './ProbeCard'
import { PowerCard } from './PowerCard'

const CAT_COLOR: Record<string, string> = {
  Facility: 'text-slate-300 border-slate-400/30',
  Cooling: 'text-sky-300 border-sky-400/30',
  Power: 'text-amber-300 border-amber-400/30',
  Network: 'text-violet-300 border-violet-400/30',
  Rack: 'text-slate-200 border-slate-300/30',
  Server: 'text-teal-300 border-teal-400/30',
  GPU: 'text-emerald-300 border-emerald-400/30',
}

export function Inspector() {
  const key = useAppStore((s) => s.inspectKey)
  const context = useAppStore((s) => s.inspectContext)
  const rackId = useAppStore((s) => s.selectedRackId)
  const pulled = useAppStore((s) => s.pulledItemId)
  const bookmarks = useAppStore((s) => s.bookmarks)
  const toggleBookmark = useAppStore((s) => s.toggleBookmark)
  const probe = useAppStore((s) => s.probe)
  const cduId = useAppStore((s) => s.selectedCduId)
  const entry = key ? KB[key] : undefined
  const rack = rackId ? RACK_BY_ID.get(rackId) : undefined
  const item = rack?.items.find((i) => i.id === pulled)
  const bm = { key: key ?? '', context: context ?? '' }
  const marked = bookmarks.some((b) => b.key === bm.key && b.context === bm.context)

  return (
    <div className="absolute z-20 top-17 right-3 bottom-3 flex w-[390px] flex-col gap-3 overflow-y-auto">
      {rack && item?.type.startsWith('hgx') && <ServerPanel rack={rack} item={item} />}
      {rack && !item && !probe && <RackPanel rack={rack} />}
      {cduId && probe && probe.kind !== 'pwr' && 'row' in probe && <CduPanel rowKey={probe.row} />}
      {probe && probe.kind === 'pwr' && <PowerCard probe={probe} />}
      {probe && probe.kind !== 'cdu' && probe.kind !== 'pwr' && <ProbeCard probe={probe} />}

      {entry && (
        <div className="panel p-4 text-[13px] leading-relaxed">
          <div className="mb-2 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <span className={`inline-block rounded border px-1.5 py-px text-[10px] tracking-wider uppercase ${CAT_COLOR[entry.category]}`}>
                {entry.category}
              </span>
              <h2 className="mt-1.5 text-base font-semibold text-slate-50">{entry.title}</h2>
              {context && <p className="text-xs text-slate-500">{context}</p>}
            </div>
            <button
              title={marked ? 'Remove bookmark' : 'Bookmark this component'}
              className={`text-lg ${marked ? 'text-amber-300' : 'text-slate-500 hover:text-amber-200'}`}
              onClick={() => toggleBookmark(bm)}
            >
              {marked ? '★' : '☆'}
            </button>
          </div>
          <Section n={1} title="What it is">{entry.what}</Section>
          <Section n={2} title="Why it matters">{entry.why}</Section>
          <Section n={3} title="How it interacts">{entry.interactions}</Section>
          <details open className="mt-3 group">
            <summary className="panel-h cursor-pointer select-none">4 · Engineering considerations</summary>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
              {entry.engineering.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </details>
          {entry.showSpecs && (
            <div className="mt-4">
              <SpecCard highlight={key === 'hgx-b300' ? 'b300' : key === 'hgx-b200' ? 'b200' : item?.type === 'hgx-b300' ? 'b300' : 'b200'} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <h4 className="panel-h">
        {n} · {title}
      </h4>
      <p className="mt-1 text-slate-300">{children}</p>
    </div>
  )
}
