import { useEffect, useMemo, useRef, useState } from 'react'
import { ROW_KEYS_ALL, RACKS_PER_ROW, MAX_SERVERS_PER_RACK, type RowKey } from '../data/layout'
import { buildInHall, restoreReferenceHall } from '../design/build'
import { BRIEF, BUSWAY_SIZES, CDU_SIZES, CHILLER_SIZES, DRY_UA_SIZES, STARTER_DESIGN, designErrors, hallSpecOf, templateOf, type FacilityDesign, type RackTemplate } from '../design/design'
import { evaluateDesign, type Check, type CheckStatus, type Evaluation } from '../design/evaluate'
import { buildReport, designStamp, risks } from '../design/report'
import { SCENARIOS, requiredScenarios, runScenario, type ScenarioResult } from '../design/suite'
import { FLUIDS } from '../sim/coolant'
import { ASSUME } from '../sim/cooling'
import { PWR } from '../sim/power'
import { useAppStore } from '../store/useAppStore'
import { useLeftInset } from './layout'

type Tab = 'brief' | 'racks' | 'cooling' | 'plant' | 'elec' | 'checks' | 'sim' | 'report'
const TABS: [Tab, string][] = [
  ['brief', 'Brief'],
  ['racks', 'Racks & layout'],
  ['cooling', 'Coolant loops'],
  ['plant', 'Facility cooling'],
  ['elec', 'Electrical'],
  ['checks', 'Budgets & checks'],
  ['sim', 'Simulate'],
  ['report', 'Report'],
]

const TONE: Record<CheckStatus, string> = { pass: 'text-emerald-300', warn: 'text-amber-300', fail: 'text-red-300' }
const COL = { b200: '#3fb6a8', b300: '#d9a441' }
const n0 = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 0 })
const n1 = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })

/** Stage 9: facility design project (spec §10 calculation lab + §11 final practical project). */
export function DesignStudio() {
  const open = useAppStore((s) => s.designOpen)
  const setOpen = useAppStore((s) => s.openDesign)
  const d = useAppStore((s) => s.design)
  const setDesign = useAppStore((s) => s.setDesign)
  const results = useAppStore((s) => s.designResults)
  const passed = useAppStore((s) => s.designPassed)
  const setPassed = useAppStore((s) => s.setDesignPassed)
  const hallSpec = useAppStore((s) => s.hallSpec)
  const left = useLeftInset()
  const [tab, setTab] = useState<Tab>('brief')
  const ev = useMemo(() => evaluateDesign(d), [d])
  const stamp = designStamp(d)
  const current = !!results && results.stamp === stamp
  const built = !!hallSpec && JSON.stringify(hallSpec) === JSON.stringify(hallSpecOf(d))
  const fails = ev.checks.filter((c) => c.status === 'fail').length
  const warns = ev.checks.filter((c) => c.status === 'warn').length
  const simPass = current ? results!.results.filter((r) => r.pass === true).length : 0
  const meets = !ev.errors.length && fails === 0 && current && requiredScenarios.every((id) => results!.results.find((r) => r.id === id)?.pass === true)

  useEffect(() => {
    if (meets && !passed) setPassed(true)
  }, [meets, passed, setPassed])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) && setOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, setOpen])
  if (!open) return null

  const up = (fn: (d: FacilityDesign) => FacilityDesign) => setDesign(fn)

  return (
    <div className="panel absolute top-17 bottom-3 z-30 flex flex-col text-xs" style={{ left, right: 404 }}>
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 p-3 pb-2">
        <h3 className="panel-h">Design project</h3>
        <input
          value={d.name}
          onChange={(e) => up((x) => ({ ...x, name: e.target.value }))}
          className="min-w-0 flex-1 rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-sm text-slate-100"
        />
        <StatusChip label="Checks" text={ev.errors.length ? 'invalid' : `${ev.checks.length - fails - warns}✓ ${warns}! ${fails}✗`} tone={ev.errors.length || fails ? 'fail' : warns ? 'warn' : 'pass'} />
        <StatusChip label="Simulation" text={!results ? 'not run' : current ? `${simPass}/${requiredScenarios.length}` : 'out of date'} tone={!current ? 'warn' : simPass === requiredScenarios.length ? 'pass' : 'fail'} />
        {passed && <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-emerald-200">★ Challenge met</span>}
        <button className={`btn ${built ? '' : 'btn-on'}`} disabled={ev.errors.length > 0} onClick={() => buildInHall(d) && setOpen(false)} title="Rebuild the 3D hall and the live simulation from this design">
          {built ? '✓ Built in hall · view' : '⚒ Build in hall'}
        </button>
        <button className="btn" onClick={() => setOpen(false)}>
          ✕
        </button>
      </div>
      <div className="flex gap-1 border-b border-white/10 px-3 py-1.5">
        {TABS.map(([t, l]) => (
          <button key={t} className={`btn px-2 ${tab === t ? 'btn-on' : ''}`} onClick={() => setTab(t)}>
            {l}
          </button>
        ))}
      </div>
      {ev.errors.length > 0 && (
        <div className="mx-3 mt-2 rounded border border-red-400/40 bg-red-500/10 p-2 text-red-100">
          {ev.errors.map((e) => (
            <div key={e}>✗ {e}</div>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto p-3">
        {tab === 'brief' && <BriefTab d={d} ev={ev} up={up} meets={meets} />}
        {tab === 'racks' && <RacksTab d={d} ev={ev} up={up} />}
        {tab === 'cooling' && <CoolingTab d={d} ev={ev} up={up} />}
        {tab === 'plant' && <PlantTab d={d} ev={ev} up={up} />}
        {tab === 'elec' && <ElecTab d={d} ev={ev} up={up} />}
        {tab === 'checks' && <ChecksTab ev={ev} />}
        {tab === 'sim' && <SimTab d={d} ev={ev} stamp={stamp} current={current} built={built} />}
        {tab === 'report' && <ReportTab d={d} ev={ev} current={current} />}
      </div>
      <p className="border-t border-white/10 px-3 py-1.5 text-[10px] text-slate-500">
        Simplified educational models running the simulator’s own physics. Not OEM-certified engineering calculations: validate every assumption (Report → section 9) with manufacturer documentation and qualified engineers.
      </p>
    </div>
  )
}

type Up = (fn: (d: FacilityDesign) => FacilityDesign) => void

function StatusChip({ label, text, tone }: { label: string; text: string; tone: CheckStatus }) {
  return (
    <span className="flex items-center gap-1 rounded border border-white/10 px-1.5 py-0.5">
      <span className="text-slate-500">{label}</span>
      <span className={`num ${TONE[tone]}`}>{text}</span>
    </span>
  )
}

function Sec({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="mb-3 flex flex-col gap-1.5">
      <h3 className="panel-h">{title}</h3>
      {children}
      {note && <p className="text-[10px] text-slate-500">{note}</p>}
    </section>
  )
}

function Num(props: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void; hint?: string }) {
  return (
    <label className="flex items-center gap-2" title={props.hint}>
      <span className="w-48 shrink-0 text-slate-400">{props.label}</span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(+e.target.value)} className="min-w-0 flex-1 accent-cyan-400" />
      <span className="num w-20 text-right text-slate-200">
        {props.value} {props.unit}
      </span>
    </label>
  )
}

function Pick<T extends string | number>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-48 shrink-0 text-slate-400">{props.label}</span>
      <select
        value={String(props.value)}
        onChange={(e) => {
          const o = props.options.find(([v]) => String(v) === e.target.value)
          if (o) props.onChange(o[0])
        }}
        className="rounded border border-white/10 bg-black/40 px-1 py-0.5 text-slate-100"
      >
        {props.options.map(([v, l]) => (
          <option key={String(v)} value={String(v)}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}

function Table({ head, rows, right = [] }: { head: string[]; rows: React.ReactNode[][]; right?: number[] }) {
  return (
    <table className="w-full border-collapse text-[11px]">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h} className={`border-b border-white/10 px-1.5 py-1 font-normal text-slate-500 ${right.includes(i) ? 'text-right' : 'text-left'}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-white/5">
            {r.map((c, j) => (
              <td key={j} className={`px-1.5 py-0.5 ${right.includes(j) ? 'num text-right' : ''}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ChecksFor({ ev, group }: { ev: Evaluation; group: Check['group'] | Check['group'][] }) {
  const gs = Array.isArray(group) ? group : [group]
  return (
    <div className="flex flex-col gap-1">
      {ev.checks
        .filter((c) => gs.includes(c.group))
        .map((c) => (
          <CheckRow key={c.id} c={c} />
        ))}
    </div>
  )
}

function CheckRow({ c }: { c: Check }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded border border-white/5 bg-white/[0.02] px-2 py-1">
      <button className="flex w-full items-baseline gap-2 text-left" onClick={() => setOpen(!open)}>
        <span className={`w-10 shrink-0 font-semibold ${TONE[c.status]}`}>{c.status === 'pass' ? 'PASS' : c.status === 'warn' ? 'CHECK' : 'FAIL'}</span>
        <span className="flex-1 text-slate-300">{c.label}</span>
        <span className="num text-right text-slate-200">{c.value}</span>
        <span className="num w-36 shrink-0 text-right text-slate-500">{c.limit}</span>
      </button>
      {open && <p className="mt-1 pl-12 text-slate-400">{c.why}</p>}
    </div>
  )
}

/* ───────── tabs ───────── */

function BriefTab({ d, ev, up, meets }: { d: FacilityDesign; ev: Evaluation; up: Up; meets: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <div className="flex flex-col gap-3 leading-relaxed">
      <Sec title="Client brief">
        <h2 className="text-sm font-semibold text-slate-100">{BRIEF.title}</h2>
        {BRIEF.text.map((t) => (
          <p key={t} className="text-slate-300">
            {t}
          </p>
        ))}
      </Sec>
      <Sec title="Requirements">
        <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
          <li>At least {n0(BRIEF.minGpus)} GPUs, with at least {BRIEF.minEachType} B200 and {BRIEF.minEachType} B300.</li>
          <li>Every capacity check passes: rack, CDU, plant (N−1 chillers at {BRIEF.designAmbientC} °C), UPS and busways in 2N, transformer and generator, battery ≥ {BRIEF.batteryMinMin} min, PUE ≤ {BRIEF.pueMax}.</li>
          <li>Simulation proves: normal operation; the {BRIEF.designAmbientC} °C design day with one chiller out; a CDU pump trip; loss of UPS A; a utility outage. GPUs stay below {BRIEF.gpuLimitC} °C and none is lost.</li>
          <li>Produce the engineering report (Report tab) with configuration, assumptions, calculations, budgets and risks.</li>
        </ul>
        {meets && <p className="rounded bg-emerald-400/10 p-2 text-emerald-200">★ This design meets the brief. Export the report and try to improve PUE or GPU margin.</p>}
      </Sec>
      <Sec title="Site shell (fixed)">
        <ul className="list-disc space-y-0.5 pl-4 text-slate-400">
          {BRIEF.shell.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </Sec>
      <Sec title="How to work">
        <ol className="list-decimal space-y-0.5 pl-4 text-slate-300">
          <li>Racks & layout: define rack builds and place them in the four rows.</li>
          <li>Coolant loops: CDU size, setpoints and pump speed. Facility cooling: dry coolers and chillers. Electrical: UPS, battery, busways.</li>
          <li>Budgets & checks update instantly. Simulate runs the coupled models on your design.</li>
          <li>Build in hall puts your design into the 3D hall and the live simulator: inspect it, open the dashboard and use the Fault lab to test more failures.</li>
        </ol>
      </Sec>
      <Sec title="Design file">
        <label className="flex items-center gap-2">
          <span className="w-48 text-slate-400">Designer (optional, shown in the report)</span>
          <input value={d.author} onChange={(e) => up((x) => ({ ...x, author: e.target.value }))} className="flex-1 rounded border border-white/10 bg-black/30 px-1.5 py-0.5" />
        </label>
        <div className="flex flex-wrap gap-1.5">
          <button
            className="btn"
            onClick={() => download(`${slug(d.name)}.design.json`, JSON.stringify(d, null, 2), 'application/json')}
          >
            Export design (JSON)
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            Import design…
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                const x = JSON.parse(await f.text()) as FacilityDesign
                if (!x.templates || !x.rows || !x.cooling || !x.elec) throw new Error('not a design file')
                up(() => ({ ...STARTER_DESIGN, ...x, cooling: { ...STARTER_DESIGN.cooling, ...x.cooling }, elec: { ...STARTER_DESIGN.elec, ...x.elec } }))
              } catch (err) {
                alert(`Could not import: ${(err as Error).message}`)
              }
            }}
          />
          <button
            className="btn btn-danger"
            onClick={() => {
              if (confirm('Replace the current draft with the starter design?')) up(() => STARTER_DESIGN)
            }}
          >
            Reset to starter design
          </button>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-slate-400">Designer’s notes (included in the report)</span>
          <textarea value={d.notes} rows={3} onChange={(e) => up((x) => ({ ...x, notes: e.target.value }))} className="rounded border border-white/10 bg-black/30 p-1.5" />
        </label>
      </Sec>
      <p className="text-slate-500">
        Current design: {ev.errors.length ? 'invalid (see errors)' : `${ev.totals.racks} racks · ${n0(ev.totals.gpus)} GPUs · ${n0(ev.totals.itKw)} kW IT · PUE ${ev.totals.pue.toFixed(3)}`}
      </p>
    </div>
  )
}

function RacksTab({ d, ev, up }: { d: FacilityDesign; ev: Evaluation; up: Up }) {
  const setT = (id: string, p: Partial<RackTemplate>) => up((x) => ({ ...x, templates: x.templates.map((t) => (t.id === id ? { ...t, ...p } : t)) }))
  const setRow = (k: RowKey, ids: string[]) => up((x) => ({ ...x, rows: { ...x.rows, [k]: ids } }))
  const used = (id: string) => ROW_KEYS_ALL.some((k) => d.rows[k].includes(id))
  return (
    <div className="flex flex-col gap-2">
      <Sec title="Rack builds" note="All servers are liquid-cooled 4U OEM HGX systems (8 GPUs each), stacked from U3; ToR and management switches in U45 and U47. Values from the hardware model with their source badges in the server spec card.">
        <Table
          head={['Name', 'HGX B200', 'HGX B300', 'GPUs', 'Power kW', 'Liquid kW', 'Flow 10 K', 'Racks', '']}
          right={[3, 4, 5, 6, 7]}
          rows={ev.templates.map(({ t, b, racks }) => [
            <input key="n" value={t.name} onChange={(e) => setT(t.id, { name: e.target.value })} className="w-full rounded border border-white/10 bg-black/30 px-1" />,
            <Stepper key="a" value={t.b200} min={0} max={MAX_SERVERS_PER_RACK - t.b300} onChange={(v) => setT(t.id, { b200: v })} color={COL.b200} />,
            <Stepper key="b" value={t.b300} min={0} max={MAX_SERVERS_PER_RACK - t.b200} onChange={(v) => setT(t.id, { b300: v })} color={COL.b300} />,
            b.gpuCount,
            n1(b.powerKw),
            n1(b.liquidHeatKw),
            n0(b.flowLpm),
            racks,
            <button
              key="x"
              className="text-slate-500 hover:text-red-300 disabled:opacity-30"
              disabled={used(t.id) || d.templates.length <= 1}
              title={used(t.id) ? 'In use in the layout' : 'Delete build'}
              onClick={() => up((x) => ({ ...x, templates: x.templates.filter((y) => y.id !== t.id) }))}
            >
              ✕
            </button>,
          ])}
        />
        <button
          className="btn self-start"
          disabled={d.templates.length >= 6}
          onClick={() =>
            up((x) => {
              const id = `t${Math.max(0, ...x.templates.map((t) => +t.id.slice(1) || 0)) + 1}`
              return { ...x, templates: [...x.templates, { id, name: `Build ${id.slice(1)}`, b200: 0, b300: 6 }] }
            })
          }
        >
          + Add rack build
        </button>
      </Sec>
      <Sec title="Hall layout" note={`Each row has ${RACKS_PER_ROW} positions filled from the CDU end, its own in-row CDU and a network rack at the far end. A row needs at least one rack.`}>
        <FloorPlan d={d} />
        {ROW_KEYS_ALL.map((k) => {
          const r = ev.rows.find((x) => x.key === k)
          return (
            <div key={k} className="flex flex-wrap items-center gap-1 rounded border border-white/5 bg-white/[0.02] p-1.5">
              <span className="w-24 text-slate-300">
                Pod {k[0]} · row {k[1]}
              </span>
              {d.rows[k].map((id, i) => (
                <select
                  key={i}
                  value={id}
                  onChange={(e) => setRow(k, d.rows[k].map((x, j) => (j === i ? e.target.value : x)))}
                  className="w-24 rounded border border-white/10 bg-black/40 px-0.5 text-[10px]"
                  title={`Position ${i + 1}`}
                >
                  {d.templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {i + 1}: {t.name}
                    </option>
                  ))}
                </select>
              ))}
              <button className="btn px-1.5" disabled={d.rows[k].length >= RACKS_PER_ROW} onClick={() => setRow(k, [...d.rows[k], d.rows[k].at(-1) ?? d.templates[0].id])}>
                +
              </button>
              <button className="btn px-1.5" disabled={d.rows[k].length <= 1} onClick={() => setRow(k, d.rows[k].slice(0, -1))}>
                −
              </button>
              <select className="rounded border border-white/10 bg-black/40 px-0.5 text-[10px]" value="" onChange={(e) => e.target.value && setRow(k, d.rows[k].map(() => e.target.value))}>
                <option value="">fill row…</option>
                {d.templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              {r && (
                <span className="num ml-auto text-slate-400">
                  {r.gpus} GPUs · {n0(r.itKw)} kW · CDU {n0(r.cduUtilPct)} %
                </span>
              )}
            </div>
          )
        })}
      </Sec>
      <ChecksFor ev={ev} group={['Brief', 'Rack']} />
    </div>
  )
}

function Stepper({ value, min, max, onChange, color }: { value: number; min: number; max: number; onChange: (v: number) => void; color: string }) {
  return (
    <span className="flex items-center gap-1">
      <button className="btn px-1.5 py-0" disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span className="num w-4 text-center" style={{ color }}>
        {value}
      </span>
      <button className="btn px-1.5 py-0" disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </span>
  )
}

/** Top-down plan of the hall shell: CDU · rack positions · network rack, coloured by server type. */
function FloorPlan({ d }: { d: FacilityDesign }) {
  const W = 26
  const H = 34
  const x0 = 40
  const yOf: Record<RowKey, number> = { '1A': 8, '1B': 8 + H + 18, '2A': 8 + 2 * H + 40, '2B': 8 + 3 * H + 58 }
  return (
    <svg viewBox={`0 0 ${x0 + (RACKS_PER_ROW + 2) * (W + 3) + 10} ${8 + 4 * H + 66}`} className="w-full max-w-[560px]">
      {(['1', '2'] as const).map((p, i) => (
        <g key={p}>
          <rect x={x0 + W + 3} y={yOf[`${p}A` as RowKey] + H} width={RACKS_PER_ROW * (W + 3) - 3} height={18} fill="#2f7de1" opacity={0.12} />
          <text x={x0 + W + 6} y={yOf[`${p}A` as RowKey] + H + 12} fontSize={9} fill="#1d5fbf">
            cold aisle · pod {p}
          </text>
          <text x={4} y={yOf[`${p}A` as RowKey] + H + 12} fontSize={10} fill="#64748b">
            Pod {p}
          </text>
          {i === 0 && null}
        </g>
      ))}
      {ROW_KEYS_ALL.map((k) => (
        <g key={k}>
          <text x={4} y={yOf[k] + H / 2 + 3} fontSize={9} fill="#64748b">
            {k}
          </text>
          <rect x={x0} y={yOf[k]} width={W} height={H} rx={2} fill="#ffffff" stroke="#94a3b8" />
          <text x={x0 + W / 2} y={yOf[k] + H / 2 + 3} fontSize={8} textAnchor="middle" fill="#0f172a">
            CDU
          </text>
          {Array.from({ length: RACKS_PER_ROW }, (_, i) => {
            const t = d.rows[k][i] ? templateOf(d, d.rows[k][i]) : undefined
            const x = x0 + (i + 1) * (W + 3)
            const n = t ? t.b200 + t.b300 : 0
            return (
              <g key={i}>
                <title>{t ? `${k} position ${i + 1}: ${t.name}` : `${k} position ${i + 1}: empty`}</title>
                <rect x={x} y={yOf[k]} width={W} height={H} rx={2} fill="none" stroke="#94a3b8" strokeDasharray={t ? undefined : '2 2'} />
                {t &&
                  Array.from({ length: n }, (_, s) => (
                    <rect key={s} x={x + 2} y={yOf[k] + H - 2 - (s + 1) * ((H - 4) / MAX_SERVERS_PER_RACK)} width={W - 4} height={(H - 4) / MAX_SERVERS_PER_RACK - 0.8} fill={s < t.b200 ? COL.b200 : COL.b300} />
                  ))}
              </g>
            )
          })}
          <rect x={x0 + (RACKS_PER_ROW + 1) * (W + 3)} y={yOf[k]} width={W} height={H} rx={2} fill="#1e2530" stroke="#1e2530" />
          <text x={x0 + (RACKS_PER_ROW + 1) * (W + 3) + W / 2} y={yOf[k] + H / 2 + 3} fontSize={8} textAnchor="middle" fill="#cbd5e1">
            NET
          </text>
        </g>
      ))}
    </svg>
  )
}

function QBox() {
  return (
    <div className="rounded border border-cyan-400/20 bg-cyan-400/5 p-2 leading-relaxed">
      <div className="mb-1 font-semibold text-cyan-100">Q = ṁ × c<sub>p</sub> × ΔT</div>
      <ul className="space-y-0.5 text-slate-300">
        <li>
          <b>Q</b>: heat carried away by the coolant, W (kW × 1000)
        </li>
        <li>
          <b>ṁ</b>: mass flow rate of coolant, kg/s. Volumetric flow V̇ = ṁ / ρ, m³/s; × 60 000 → L/min
        </li>
        <li>
          <b>
            c<sub>p</sub>
          </b>
          : specific heat capacity of the coolant, J/(kg·K). Water ≈ 4,180; PG25 ≈ 3,930
        </li>
        <li>
          <b>ΔT</b>: return minus supply temperature, K (a difference of 1 °C = 1 K)
        </li>
      </ul>
    </div>
  )
}

function CoolingTab({ d, ev, up }: { d: FacilityDesign; ev: Evaluation; up: Up }) {
  const c = d.cooling
  const set = (p: Partial<FacilityDesign['cooling']>) => up((x) => ({ ...x, cooling: { ...x.cooling, ...p } }))
  const fl = FLUIDS[c.fluidId]
  const worst = ev.rows.length ? ev.rows.reduce((m, r) => (r.liquidKw > m.liquidKw ? r : m)) : null
  return (
    <div className="flex flex-col gap-2">
      <Sec title="Technology cooling system (secondary loop, one CDU per row)">
        <Pick label="Coolant" value={c.fluidId} options={Object.values(FLUIDS).map((f) => [f.id, f.name] as [typeof c.fluidId, string])} onChange={(v) => set({ fluidId: v })} />
        <Pick label="CDU rated capacity" value={c.cduCapacityKw} options={CDU_SIZES.map((s) => [s, `${s} kW`] as [number, string])} onChange={(v) => set({ cduCapacityKw: v })} />
        <Num label="TCS supply setpoint" value={c.tcsSupplySetC} min={17} max={45} step={0.5} unit="°C" onChange={(v) => set({ tcsSupplySetC: v })} />
        <Num label="CDU pump speed" value={c.pumpSpeedPct} min={30} max={100} step={1} unit="%" onChange={(v) => set({ pumpSpeedPct: v })} />
        <label className="flex items-center gap-2">
          <span className="w-48 text-slate-400">Run both pumps (no standby)</span>
          <input type="checkbox" checked={c.runBoth} onChange={(e) => set({ runBoth: e.target.checked })} />
        </label>
        <p className="text-[10px] text-slate-500">
          CDU rating basis (educational): {ASSUME.designDeltaTK} K ΔT, {ASSUME.ratedApproachK} K approach. Design flow at this size: {n0(ev.cdu.designLpm)} L/min; heat-exchanger UA {n0(ev.cdu.uaKwK)} kW/K.
        </p>
      </Sec>
      <QBox />
      {worst && (
        <p className="num rounded bg-black/30 p-2 text-slate-300">
          Row {worst.key}: Q = {n0(worst.liquidKw)} kW, ΔT = {n1(worst.deltaT)} K → ṁ = {n0(worst.liquidKw * 1000)} / ({fl.cp} × {n1(worst.deltaT)}) = {((worst.liquidKw * 1000) / (fl.cp * worst.deltaT)).toFixed(2)} kg/s → V̇ ={' '}
          {n0(((worst.liquidKw * 1000) / (fl.cp * worst.deltaT) / fl.rho) * 60000)} L/min (model: {n0(worst.flowLpm)} L/min)
        </p>
      )}
      <Sec title="Loops at 100 % IT load (steady state)">
        <Table
          head={['Row', 'Liquid kW', 'CDU use', 'Flow for 10 K', 'Flow L/min', 'ΔT K', 'Δp bar', 'Pumps kW', 'One pump L/min', 'Setpoint']}
          right={[1, 2, 3, 4, 5, 6, 7, 8]}
          rows={ev.rows.map((r) => [
            r.key,
            n0(r.liquidKw),
            <span key="u" className={r.cduUtilPct > 100 ? 'text-red-300' : r.cduUtilPct > 90 ? 'text-amber-300' : ''}>
              {n0(r.cduUtilPct)} %
            </span>,
            n0(r.reqFlowLpm),
            n0(r.flowLpm),
            n1(r.deltaT),
            r.dpBar.toFixed(2),
            n1(r.pumpKw),
            n0(r.onePumpLpm),
            r.setpointHeld ? <span className="text-emerald-300">held</span> : <span className="text-red-300">lost</span>,
          ])}
        />
      </Sec>
      <ChecksFor ev={ev} group="Cooling" />
    </div>
  )
}

function PlantTab({ d, ev, up }: { d: FacilityDesign; ev: Evaluation; up: Up }) {
  const c = d.cooling
  const set = (p: Partial<FacilityDesign['cooling']>) => up((x) => ({ ...x, cooling: { ...x.cooling, ...p } }))
  const pl = ev.plant
  return (
    <div className="flex flex-col gap-2">
      <Sec title="Facility water system (primary loop)" note="Dry coolers reject heat to outdoor air for free (fans only) while the facility-water return is warmer than outdoors. Trim chillers cover the rest at a COP of 5 (educational). Warmer water means more free cooling and less chiller energy, but warmer GPUs.">
        <Num label="Facility water supply setpoint" value={c.fwsSupplyC} min={14} max={40} step={0.5} unit="°C" onChange={(v) => set({ fwsSupplyC: v })} />
        <Pick label="Dry-cooler bank (UA at full fans)" value={c.dryUaKwK} options={DRY_UA_SIZES.map((s) => [s, `${s} kW/K`] as [number, string])} onChange={(v) => set({ dryUaKwK: v })} />
        <Num label="Trim chillers installed" value={c.chillers} min={0} max={4} step={1} unit="" onChange={(v) => set({ chillers: v })} />
        <Pick label="Chiller capacity, each" value={c.chillerKw} options={CHILLER_SIZES.map((s) => [s, `${s} kW`] as [number, string])} onChange={(v) => set({ chillerKw: v })} />
      </Sec>
      <Sec title="Heat-rejection budget">
        <Table
          head={['Item', 'kW']}
          right={[1]}
          rows={[
            ['Heat into facility water (all CDUs, 100 % load)', n0(pl.heatKw)],
            [`Facility-water return temperature`, `${n1(ev.totals.fwsReturnC ?? 0)} °C`],
            [`Dry coolers at ${BRIEF.normalAmbientC} °C outdoor`, n0(pl.dryNormalKw)],
            [`Dry coolers at ${BRIEF.designAmbientC} °C outdoor`, n0(pl.dryDesignKw)],
            ['Chillers installed', n0(pl.chillerKw)],
            ['Chillers with one out of service (N−1)', n0(pl.chillerN1Kw)],
            [`Capacity on the ${BRIEF.designAmbientC} °C day, N−1`, n0(pl.capN1DesignKw)],
            ['Margin', <span key="m" className={pl.marginKw < 0 ? 'text-red-300' : 'text-emerald-300'}>{n0(pl.marginKw)}</span>],
          ]}
        />
        <p className="text-[10px] text-slate-500">Dry-cooler duty = UA × (T_FWS,return − T_outdoor), estimated with the plant at its setpoint. On a hot day the water runs warmer and the dry coolers reject more: Simulate shows the real outcome.</p>
      </Sec>
      <ChecksFor ev={ev} group={['Plant', 'Efficiency']} />
    </div>
  )
}

function ElecTab({ d, ev, up }: { d: FacilityDesign; ev: Evaluation; up: Up }) {
  const e = d.elec
  const set = (p: Partial<FacilityDesign['elec']>) => up((x) => ({ ...x, elec: { ...x.elec, ...p } }))
  const t = ev.totals
  return (
    <div className="flex flex-col gap-2">
      <Sec title="2N electrical chain (per side)">
        <Num label={`UPS modules (${PWR.upsModuleKw} kW each)`} value={e.upsModules} min={1} max={8} step={1} unit="" onChange={(v) => set({ upsModules: v })} />
        <Num label="Usable battery energy" value={e.batteryKwh} min={100} max={2000} step={50} unit="kWh" onChange={(v) => set({ batteryKwh: v })} />
        <Pick label="Busway rating (each row, each side)" value={e.buswayRatingA} options={BUSWAY_SIZES.map((s) => [s, `${s} A`] as [number, string])} onChange={(v) => set({ buswayRatingA: v })} />
        <Pick label="UPS mode" value={e.upsMode} options={[['double', 'Double conversion'], ['eco', 'Eco mode (bypass)']]} onChange={(v) => set({ upsMode: v })} />
        <label className="flex items-center gap-2">
          <span className="w-48 text-slate-400">CDU pumps on UPS</span>
          <input type="checkbox" checked={e.pumpsOnUps} onChange={(x) => set({ pumpsOnUps: x.target.checked })} />
        </label>
      </Sec>
      <div className="rounded border border-cyan-400/20 bg-cyan-400/5 p-2">
        <div className="font-semibold text-cyan-100">I = P / (√3 × V<sub>LL</sub> × PF)</div>
        <p className="text-slate-300">
          P real power, W · V<sub>LL</sub> line-to-line voltage ({PWR.lvV} V) · PF power factor ({PWR.pf}). In 2N each side normally carries half; if one side fails, the other carries everything, so every component is sized for 100 % on one side.
        </p>
      </div>
      {ev.rows.length > 0 && (
        <Sec title="Power budget at 100 % IT load">
          <Table
            head={['Row', 'IT kW', 'Busway A (normal)', 'Busway A (one side)', 'Rating']}
            right={[1, 2, 3, 4]}
            rows={ev.rows.map((r) => [
              r.key,
              n0(r.itKw),
              n0(r.busAmpsNormal),
              <span key="b" className={r.busAmps2N > e.buswayRatingA ? 'text-red-300' : r.busAmps2N > e.buswayRatingA * 0.9 ? 'text-amber-300' : ''}>
                {n0(r.busAmps2N)}
              </span>,
              e.buswayRatingA,
            ])}
          />
          <Table
            head={['Item', 'kW']}
            right={[1]}
            rows={[
              ['GPU power (nominal)', n0(t.gpuKw)],
              ['IT load', n0(t.itKw)],
              ['Electrical losses', n0(t.lossKw)],
              ['Mechanical (incl. pumps, chillers)', n0(t.mechKw)],
              ['Facility total', n0(t.facilityKw)],
              ['UPS load on one side (2N)', `${n0(t.upsLoadKw2N)} of ${n0(t.upsCapKw)}`],
            ]}
          />
        </Sec>
      )}
      <ChecksFor ev={ev} group="Electrical" />
    </div>
  )
}

function ChecksTab({ ev }: { ev: Evaluation }) {
  if (ev.errors.length) return <p className="text-slate-400">Fix the design errors first.</p>
  const t = ev.totals
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-4 gap-1.5">
        {[
          ['GPUs', n0(t.gpus), `${n0(t.b200Gpus)} B200 · ${n0(t.b300Gpus)} B300`],
          ['IT power', `${n0(t.itKw)} kW`, `GPUs ${n0(t.gpuKw)} kW`],
          ['Facility power', `${n0(t.facilityKw)} kW`, `PUE ${t.pue.toFixed(3)}`],
          ['Heat', `${n0(t.liquidKw)} kW liquid`, `${n0(t.airKw)} kW air`],
          ['FP8 dense (peak)', `${n0(t.pfp8DensePf)} PF`, 'NVIDIA: 5 PF per GPU'],
          ['Hottest GPU', `${n1(t.gpuMaxC)} °C`, 'steady, normal day'],
          ['Facility water', `${n0(t.fwsFlowLpm)} L/min`, `return ${n1(t.fwsReturnC)} °C`],
          ['Battery', `${n1(t.batteryMin)} min`, 'one side, full load'],
        ].map(([a, b, c]) => (
          <div key={a} className="rounded border border-white/10 bg-white/[0.03] p-1.5">
            <div className="text-[10px] text-slate-500">{a}</div>
            <div className="num text-sm text-slate-100">{b}</div>
            <div className="text-[10px] text-slate-500">{c}</div>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-slate-500">Click a check for the reasoning behind it.</p>
      {(['Brief', 'Rack', 'Cooling', 'Plant', 'Electrical', 'Efficiency'] as const).map((g) => (
        <Sec key={g} title={g}>
          <ChecksFor ev={ev} group={g} />
        </Sec>
      ))}
    </div>
  )
}

function SimTab({ d, ev, stamp, current, built }: { d: FacilityDesign; ev: Evaluation; stamp: string; current: boolean; built: boolean }) {
  const results = useAppStore((s) => s.designResults)
  const setResults = useAppStore((s) => s.setDesignResults)
  const setLeftTab = useAppStore((s) => s.setLeftTab)
  const openDesign = useAppStore((s) => s.openDesign)
  const openDash = useAppStore((s) => s.openDash)
  const hallSpec = useAppStore((s) => s.hallSpec)
  const [running, setRunning] = useState<string | null>(null)
  const [partial, setPartial] = useState<ScenarioResult[]>([])

  const run = () => {
    if (designErrors(d).length) return
    const out: ScenarioResult[] = []
    setPartial([])
    const next = (i: number) => {
      if (i >= SCENARIOS.length) {
        setRunning(null)
        setResults({ stamp, at: new Date().toISOString(), results: out })
        return
      }
      setRunning(SCENARIOS[i].title)
      // yield to the browser between scenarios so progress paints
      setTimeout(() => {
        out.push(runScenario(d, SCENARIOS[i]))
        setPartial(out.slice())
        next(i + 1)
      }, 30)
    }
    next(0)
  }
  const shown = running ? partial : (results?.results ?? [])

  return (
    <div className="flex flex-col gap-2">
      <p className="text-slate-300">
        Each scenario runs the simulator’s coupled transient models (coolant hydraulics and temperatures, GPU throttling, the 2N power chain with UPS, generators and breakers, the facility-water plant and alarms) on your design, faster than real time, without touching the live hall.
      </p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="btn btn-on" disabled={!!running || ev.errors.length > 0} onClick={run}>
          {running ? 'Running…' : '▶ Run simulation suite'}
        </button>
        {running && <span className="text-cyan-200">{running}</span>}
        {!running && results && (
          <span className={current ? 'text-slate-500' : 'text-amber-300'}>
            {current ? `Run ${new Date(results.at).toLocaleString()}` : 'The design changed since this run: results are out of date'}
          </span>
        )}
      </div>
      {shown.map((r) => (
        <div key={r.id} className={`rounded border p-2 ${r.pass === null ? 'border-white/10' : r.pass ? 'border-emerald-400/30 bg-emerald-400/5' : 'border-red-400/40 bg-red-500/5'}`}>
          <div className="flex items-baseline gap-2">
            <span className={`font-semibold ${r.pass === null ? 'text-slate-300' : r.pass ? 'text-emerald-300' : 'text-red-300'}`}>{r.pass === null ? 'INFO' : r.pass ? 'PASS' : 'FAIL'}</span>
            <span className="flex-1 text-slate-100">{r.title}</span>
            <span className="num text-slate-500">{r.simS} s simulated</span>
          </div>
          <p className="text-slate-400">{r.what}</p>
          {r.criteria.length > 0 && (
            <ul className="mt-1">
              {r.criteria.map((c) => (
                <li key={c.label} className={c.ok ? 'text-emerald-200' : 'text-red-200'}>
                  {c.ok ? '✓' : '✗'} {c.label}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1 grid grid-cols-2 gap-x-3">
            {r.metrics.map(([a, b]) => (
              <div key={a} className="flex justify-between gap-2">
                <span className="text-slate-500">{a}</span>
                <span className="num text-right text-slate-200">{b}</span>
              </div>
            ))}
          </div>
          {r.notes.map((n) => (
            <p key={n} className="mt-1 text-amber-200">
              {n}
            </p>
          ))}
        </div>
      ))}
      <Sec title="Test it live in 3D" note="Building replaces the hall’s racks, CDU/plant settings and electrical sizing. The curriculum’s lessons restore the reference hall when they run a demonstration.">
        <div className="flex flex-wrap gap-1.5">
          <button
            className="btn btn-on"
            disabled={ev.errors.length > 0}
            onClick={() => {
              if (!built) buildInHall(d)
              openDesign(false)
              setLeftTab('faults')
            }}
          >
            {built ? 'Open the fault lab on this design' : 'Build in hall and open the fault lab'}
          </button>
          <button
            className="btn"
            disabled={ev.errors.length > 0}
            onClick={() => {
              if (!built) buildInHall(d)
              openDesign(false)
              openDash('overview')
            }}
          >
            {built ? 'Open the dashboard' : 'Build and open the dashboard'}
          </button>
          {hallSpec && (
            <button className="btn" onClick={restoreReferenceHall}>
              Restore reference hall
            </button>
          )}
        </div>
      </Sec>
    </div>
  )
}

function ReportTab({ d, ev, current }: { d: FacilityDesign; ev: Evaluation; current: boolean }) {
  const results = useAppStore((s) => s.designResults)
  const html = useMemo(() => (ev.errors.length ? '' : buildReport(d, ev, results?.results ?? null, current)), [d, ev, results, current])
  if (ev.errors.length) return <p className="text-slate-400">Fix the design errors first.</p>
  const rk = risks(ev, current ? (results?.results ?? null) : null)
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="btn btn-on" onClick={() => download(`${slug(d.name)}-report.html`, html, 'text/html')}>
          ⬇ Download report (HTML)
        </button>
        <button
          className="btn"
          onClick={() => {
            const w = window.open('', '_blank')
            if (!w) return alert('Pop-up blocked: allow pop-ups or use Download.')
            w.document.write(html)
            w.document.close()
            setTimeout(() => w.print(), 300)
          }}
        >
          Print / save as PDF
        </button>
        <span className="text-slate-500">
          {rk.filter((r) => r.severity === 'high').length} high · {rk.filter((r) => r.severity === 'medium').length} medium risks · {!results ? 'simulation not run' : current ? 'simulation current' : 'simulation out of date'}
        </span>
      </div>
      <iframe title="Report preview" srcDoc={html} className="min-h-[520px] w-full flex-1 rounded border border-white/10 bg-[#ffffff]" />
    </div>
  )
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design'
