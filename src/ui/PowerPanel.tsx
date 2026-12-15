import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useSim } from '../sim/engine'
import { PWR, ROW_KEYS, upsCapacityKw, type BusDyn, type SideDyn } from '../sim/power'
import type { PowerEquip } from '../sim/probe'
import { useAppStore } from '../store/useAppStore'
import { AXIS, ClockBar, EventLog, TOOLTIP_STYLE, fmtT } from './SimControls'

/* Status palette (reserved for state; always paired with a text label). */
export const ST = { ok: '#2fbf71', warn: '#f0b429', crit: '#ef4444', off: '#4b5563' } as const
type Tone = keyof typeof ST

/* Categorical slots 1–2 for side A / side B (validated on #0f1216 in Stage 4). */
const SIDE_COLOR = { A: '#338ced', B: '#e76624' } as const

export const UPS_LABEL: Record<SideDyn['ups'], string> = { online: 'Double conversion', eco: 'Eco-mode', battery: 'ON BATTERY', bypass: 'STATIC BYPASS', off: 'OUTPUT OFF' }
export const GEN_LABEL: Record<SideDyn['gen'], string> = { off: 'Standby', starting: 'Starting', running: 'Running', failed: 'FAILED' }
export const SRC_LABEL: Record<SideDyn['source'], string> = { utility: 'Utility', gen: 'Generator', none: 'NO SOURCE' }

export function upsTone(s: SideDyn): Tone {
  return s.ups === 'off' ? 'crit' : s.ups === 'battery' || s.ups === 'bypass' ? 'warn' : 'ok'
}
export function busTone(b: BusDyn, ratingA: number): Tone {
  if (b.tripped) return 'crit'
  if (!b.live) return 'off'
  const m = b.amps / ratingA
  return m > 1 ? 'crit' : m > 0.8 ? 'warn' : 'ok'
}
export function busState(b: BusDyn) {
  return b.tripped ? 'TRIPPED' : b.open ? 'Open (maint.)' : b.live ? 'Live' : 'Dead'
}

export function PowerPanel() {
  const pw = useSim((s) => s.snap.power)
  const hist = useSim((s) => s.powerHistory)
  const ep = useAppStore((s) => s.elec)
  const load = useAppStore((s) => s.cooling.itLoadPct)
  const setCooling = useAppStore((s) => s.setCooling)
  const set = useAppStore((s) => s.setElec)
  const reset = useAppStore((s) => s.resetElec)
  const inspect = useAppStore((s) => s.inspect)
  const t = pw.totals
  const cap = upsCapacityKw(ep)

  const flip = (k: 'utility' | 'genAvail' | 'upsFault', i: number) => {
    const a: [boolean, boolean] = [...ep[k]]
    a[i] = !a[i]
    set({ [k]: a })
  }
  const siteOut = !ep.utility[0] && !ep.utility[1]
  const pick = (equip: PowerEquip, side?: 'A' | 'B', row?: string) =>
    inspect(equip === 'tx' ? 'transformer' : equip === 'lv' ? 'switchgear' : equip === 'utility' ? 'utility-feed' : equip, side ? `Side ${side}${row ? ` · row ${row}` : ''}` : null, {
      kind: 'pwr',
      equip,
      side,
      row,
    })

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2">
        <ClockBar title="Electrical simulation" />
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="panel-h">Scenario controls</h3>
          <button className="btn px-1.5 py-0.5 text-[10px]" onClick={reset}>
            Reset
          </button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(['A', 'B'] as const).map((S, i) => (
            <div key={S} className="flex flex-col gap-1">
              <Toggle ok={ep.utility[i]} onClick={() => flip('utility', i)} on={`Utility ${S}: on`} off={`Utility ${S}: LOST`} />
              <Toggle ok={ep.genAvail[i]} onClick={() => flip('genAvail', i)} on={`Gen ${S}: ready`} off={`Gen ${S}: WON'T START`} />
              <Toggle ok={!ep.upsFault[i]} onClick={() => flip('upsFault', i)} on={`UPS ${S}: healthy`} off={`UPS ${S}: FAULT`} />
            </div>
          ))}
        </div>
        <button
          className={`btn ${siteOut ? 'border-red-400/50 bg-red-500/15 text-red-200' : ''}`}
          onClick={() => set({ utility: siteOut ? [true, true] : [false, false] })}
        >
          {siteOut ? 'Restore grid (both utilities)' : '⚡ Site-wide grid outage (A + B)'}
        </button>
        <Slider label="IT load" unit="%" min={0} max={120} step={5} value={load} onChange={(v) => setCooling({ itLoadPct: v })} />
        <Slider label="UPS modules / side" unit={`× ${PWR.upsModuleKw / 1000} MW`} min={2} max={8} step={1} value={ep.upsModules} onChange={(v) => set({ upsModules: v })} />
        <Slider label="Battery / side" unit="kWh" min={50} max={1500} step={50} value={ep.batteryKwh} onChange={(v) => set({ batteryKwh: v })} />
        <label className="flex items-center gap-2">
          <span className="w-28 text-slate-400">Busway rating</span>
          <select
            value={ep.buswayRatingA}
            onChange={(e) => set({ buswayRatingA: +e.target.value })}
            className="flex-1 rounded border border-white/10 bg-slate-900 px-1 py-0.5"
          >
            {[800, 1000, 1250, 1600, 2000, 2500].map((a) => (
              <option key={a} value={a}>
                {a} A
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="w-28 text-slate-400">UPS mode</span>
          <select value={ep.upsMode} onChange={(e) => set({ upsMode: e.target.value as 'double' | 'eco' })} className="flex-1 rounded border border-white/10 bg-slate-900 px-1 py-0.5">
            <option value="double">Double conversion</option>
            <option value="eco">Eco-mode</option>
          </select>
        </label>
        <button className={`btn ${ep.pumpsOnUps ? 'btn-on' : ''}`} onClick={() => set({ pumpsOnUps: !ep.pumpsOnUps })}>
          CDU pumps on UPS: {ep.pumpsOnUps ? 'yes' : 'no (generator-backed only)'}
        </button>
        <p className="text-[10px] text-slate-500">
          Try: fail Utility A, then Gen A, and watch the battery run down. Or set the busway to 1,000 A and fail UPS A at 60×. Or turn off CDU pumps on UPS and run a site outage, then
          watch the Cooling tab.
        </p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="panel-h">Single-line diagram · live</h3>
        <OneLine pick={pick} />
        <div className="flex flex-wrap gap-x-3 text-[10px] text-slate-400">
          {(
            [
              ['ok', 'normal'],
              ['warn', 'degraded / backup'],
              ['crit', 'lost / tripped'],
              ['off', 'de-energised'],
            ] as [Tone, string][]
          ).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm" style={{ background: ST[k] }} />
              {l}
            </span>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-1">
        <h3 className="panel-h">A / B sides</h3>
        <table className="w-full text-[11px]">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="font-normal" />
              {pw.sides.map((s) => (
                <th key={s.side} className="font-normal">
                  Side {s.side}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="num">
            <Tr label="LV source" cells={pw.sides.map((s) => [SRC_LABEL[s.source], s.source === 'utility' ? 'ok' : s.source === 'gen' ? 'warn' : 'crit'])} />
            <Tr label="Generator" cells={pw.sides.map((s) => [GEN_LABEL[s.gen] + (s.gen === 'starting' ? ` ${Math.max(0, s.genT).toFixed(0)} s` : ''), s.gen === 'failed' ? 'crit' : s.gen === 'off' ? undefined : 'warn'])} />
            <Tr label="UPS" cells={pw.sides.map((s) => [UPS_LABEL[s.ups], upsTone(s)])} />
            <Tr label="UPS output" cells={pw.sides.map((s) => [`${s.upsOutKw.toFixed(0)} kW · ${(s.upsLoadFrac * 100).toFixed(0)} %`, s.upsLoadFrac > 1 ? 'crit' : s.upsLoadFrac > 0.8 ? 'warn' : undefined])} />
            <Tr label="UPS efficiency" cells={pw.sides.map((s) => [s.upsOutKw > 0 ? `${(s.upsEff * 100).toFixed(1)} %` : '—'])} />
            <Tr label="Battery" cells={pw.sides.map((s) => [`${(s.soc * 100).toFixed(0)} %${s.battKw > 1 ? ` · ${s.runtimeMin?.toFixed(1)} min left` : s.battKw < -1 ? ' · charging' : ''}`, s.soc < 0.2 ? 'crit' : s.battKw > 1 ? 'warn' : undefined])} />
            <Tr label="LV board load" cells={pw.sides.map((s) => [`${s.lvKw.toFixed(0)} kW`])} />
          </tbody>
        </table>
        <p className="text-[10px] text-slate-500">
          UPS capacity {cap.toLocaleString()} kW per side ({ep.upsModules} × {PWR.upsModuleKw} kW). In 2N each side must be able to carry the whole IT load alone.
        </p>
      </section>

      <section className="flex flex-col gap-1">
        <h3 className="panel-h">Row busways · {ep.buswayRatingA} A rating</h3>
        <table className="w-full text-[11px]">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="font-normal">Row</th>
              <th className="font-normal">Side A</th>
              <th className="font-normal">Side B</th>
            </tr>
          </thead>
          <tbody className="num">
            {ROW_KEYS.map((row) => (
              <tr key={row}>
                <td className="text-slate-300">{row}</td>
                {(['A', 'B'] as const).map((S) => {
                  const b = pw.buses.find((x) => x.key === `${row}:${S}`)!
                  const tone = busTone(b, ep.buswayRatingA)
                  return (
                    <td key={S} className="cursor-pointer hover:bg-white/5" onClick={() => pick('busway', S, row)}>
                      <span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: ST[tone] }} />
                      {b.live ? `${b.amps.toFixed(0)} A · ${((b.amps / ep.buswayRatingA) * 100).toFixed(0)} %` : busState(b)}
                      {b.heat > 0.02 && !b.tripped && <span className="text-amber-300"> · trip {(b.heat * 100).toFixed(0)} %</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="flex flex-col gap-1">
        <h3 className="panel-h">Energy & PUE</h3>
        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
          <Kv k="IT input (rack PDUs)" v={`${t.itKw.toFixed(0)} kW`} />
          <Kv k="  of which PSU losses" v={`${t.psuLossKw.toFixed(0)} kW`} dim />
          <Kv k="UPS losses" v={`${t.upsLossKw.toFixed(0)} kW`} />
          <Kv k="Busway losses" v={`${t.busLossKw.toFixed(1)} kW`} />
          <Kv k="Transformer losses" v={`${t.txLossKw.toFixed(0)} kW`} />
          <Kv k="Cooling plant + misc" v={`${t.mechKw.toFixed(0)} kW`} />
          <Kv k="CDU pumps" v={`${t.pumpKw.toFixed(1)} kW`} />
          <Kv k="Facility input" v={`${t.facilityKw.toFixed(0)} kW`} />
        </div>
        <div className="mt-1 flex items-baseline justify-between rounded border border-white/10 bg-black/20 px-2 py-1">
          <span className="text-slate-400">PUE (instantaneous)</span>
          <span className="num text-lg text-slate-50">{t.pue == null ? '—' : t.pue.toFixed(3)}</span>
        </div>
        {t.pue == null && <p className="text-[10px] text-slate-500">PUE is not meaningful while batteries are discharging or IT is off.</p>}
        <p className="text-[10px] text-slate-500">
          PUE = facility input ÷ IT input. Cooling-plant power is an assumption: {PWR.rejectKwPerKw} kW per kW of liquid heat and {PWR.airKwPerKw} kW per kW of air heat. PSU
          losses count as IT because they are measured downstream of the rack PDU.
        </p>
      </section>

      <section className="flex flex-col gap-1">
        <h3 className="panel-h">UPS output, kW</h3>
        <Legend />
        <div className="h-28">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={hist} margin={{ top: 4, right: 6, bottom: 0, left: -12 }}>
              <CartesianGrid stroke="#ffffff12" vertical={false} />
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={fmtT} tick={AXIS} stroke="#ffffff22" />
              <YAxis tick={AXIS} stroke="#ffffff22" domain={[0, 'auto']} width={44} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(v) => `t = ${fmtT(Number(v))}`} formatter={(v) => `${Number(v).toFixed(0)} kW`} />
              <Line dataKey="upsA" name="UPS A" stroke={SIDE_COLOR.A} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="upsB" name="UPS B" stroke={SIDE_COLOR.B} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="text-[10px] text-slate-500">Battery state of charge, %</div>
        <div className="h-20">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={hist} margin={{ top: 2, right: 6, bottom: 0, left: -12 }}>
              <CartesianGrid stroke="#ffffff12" vertical={false} />
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={fmtT} tick={AXIS} stroke="#ffffff22" hide />
              <YAxis tick={AXIS} stroke="#ffffff22" domain={[0, 100]} width={44} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(v) => `t = ${fmtT(Number(v))}`} formatter={(v) => `${Number(v).toFixed(1)} %`} />
              <Line dataKey="socA" name="Battery A" stroke={SIDE_COLOR.A} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="socB" name="Battery B" stroke={SIDE_COLOR.B} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <EventLog />
      </section>

      <section className="rounded border border-white/10 bg-black/20 p-2 text-[10px] leading-snug text-slate-500">
        <b className="text-slate-400">Model scope:</b> educational, balanced three-phase steady values updated every 50 ms. No harmonics, fault currents, protection coordination, generator
        dynamics or voltage regulation. Ratings, efficiency curves, timings and the breaker curve (compressed so trips happen in minutes) are assumptions. PSU data: Supermicro 4U DLC HGX
        B200 example (4 × 6.6 kW, 2+2); efficiencies are the 80 PLUS Titanium minimums. Use a power-system study and OEM data for design.
      </section>
    </div>
  )
}

/* ───────── single-line diagram ───────── */

function OneLine({ pick }: { pick: (e: PowerEquip, side?: 'A' | 'B', row?: string) => void }) {
  const pw = useSim((s) => s.snap.power)
  const rating = useAppStore((s) => s.elec.buswayRatingA)
  const W = 264
  const colX = { A: 78, B: 186 }
  const genX = { A: 22, B: 242 }
  const Y = { util: 14, tx: 46, lv: 80, ups: 118, rpp: 154, rows: 214 }
  const rowX = ROW_KEYS.map((_, i) => 36 + i * 64)

  return (
    <svg viewBox={`0 0 ${W} 236`} className="w-full select-none" role="img" aria-label="Live single-line diagram of the A and B power chains">
      {pw.sides.map((s) => {
        const S = s.side
        const x = colX[S]
        const onUtil = s.source === 'utility'
        const lv: Tone = s.source === 'utility' ? 'ok' : s.source === 'gen' ? 'warn' : 'crit'
        const ups = upsTone(s)
        const out: Tone = s.upsLive ? (ups === 'ok' ? 'ok' : 'warn') : 'crit'
        return (
          <g key={S}>
            {/* conductors */}
            <Wire x1={x} y1={Y.util} x2={x} y2={Y.tx} tone={s.utilityOk ? 'ok' : 'off'} />
            <Wire x1={x} y1={Y.tx} x2={x} y2={Y.lv} tone={onUtil ? 'ok' : 'off'} />
            <Wire x1={genX[S]} y1={Y.lv - 22} x2={genX[S]} y2={Y.lv} tone={s.gen === 'running' ? 'warn' : 'off'} />
            <Wire x1={genX[S]} y1={Y.lv} x2={x} y2={Y.lv} tone={s.source === 'gen' ? 'warn' : 'off'} />
            <Wire x1={x} y1={Y.lv} x2={x} y2={Y.ups} tone={s.lvLive ? lv : 'off'} />
            <Wire x1={x} y1={Y.ups} x2={x} y2={Y.rpp} tone={out} />
            {/* nodes */}
            <Node x={x} y={Y.util} label={`Utility ${S}`} sub={s.utilityOk ? `${PWR.mvKv} kV` : 'LOST'} tone={s.utilityOk ? 'ok' : 'crit'} onClick={() => pick('utility', S)} />
            <Node x={x} y={Y.tx} label={`TX-${S}`} sub={onUtil ? `${((s.lvKw / PWR.pf / PWR.txKva) * 100).toFixed(0)} %` : 'idle'} tone={onUtil ? 'ok' : 'off'} onClick={() => pick('tx', S)} />
            <Node x={genX[S]} y={Y.lv - 30} w={34} label={`G-${S}`} sub={GEN_LABEL[s.gen]} tone={s.gen === 'failed' ? 'crit' : s.gen === 'off' ? 'off' : 'warn'} onClick={() => pick('gen', S)} />
            <Node x={x} y={Y.lv} label={`LV-${S}`} sub={SRC_LABEL[s.source]} tone={lv} onClick={() => pick('lv', S)} />
            <Node x={x} y={Y.ups} label={`UPS-${S}`} sub={UPS_LABEL[s.ups]} tone={ups} onClick={() => pick('ups', S)} />
            {/* battery bar */}
            <g className="cursor-pointer" onClick={() => pick('battery', S)}>
              <title>{`Battery ${S}: ${(s.soc * 100).toFixed(0)} %`}</title>
              <rect x={x + (S === 'A' ? -48 : 36)} y={Y.ups - 9} width={12} height={18} rx={2} fill="none" stroke="#ffffff40" />
              <rect x={x + (S === 'A' ? -46 : 38)} y={Y.ups + 7 - 14 * s.soc} width={8} height={14 * s.soc} fill={s.soc < 0.2 ? ST.crit : s.battKw > 1 ? ST.warn : ST.ok} />
            </g>
            <Node x={x} y={Y.rpp} label={`PDU-${S}`} sub={s.upsLive ? `${s.rppKw.toFixed(0)} kW` : 'dead'} tone={out} onClick={() => pick('rpp', S)} />
            {/* busways to rows */}
            {ROW_KEYS.map((row, i) => {
              const b = pw.buses.find((q) => q.key === `${row}:${S}`)!
              const tone = busTone(b, rating)
              const midY = S === 'A' ? 176 : 190
              return (
                <g key={row} className="cursor-pointer" onClick={() => pick('busway', S, row)}>
                  <title>{`Busway ${row} side ${S}: ${busState(b)}, ${b.amps.toFixed(0)} A`}</title>
                  <polyline
                    points={`${x},${Y.rpp + 8} ${x},${midY} ${rowX[i] + (S === 'A' ? -5 : 5)},${midY} ${rowX[i] + (S === 'A' ? -5 : 5)},${Y.rows - 9}`}
                    fill="none"
                    stroke={ST[tone]}
                    strokeWidth={b.live ? 1.5 + 2 * Math.min(1, b.amps / rating) : 1.5}
                    strokeDasharray={b.tripped || b.open ? '3 2' : undefined}
                    opacity={tone === 'off' ? 0.6 : 1}
                  />
                </g>
              )
            })}
          </g>
        )
      })}
      {ROW_KEYS.map((row, i) => {
        const r = pw.supply[row]
        const tone: Tone = r.feeds === 2 ? 'ok' : r.feeds === 1 ? 'warn' : 'crit'
        return (
          <g key={row}>
            <rect x={rowX[i] - 22} y={Y.rows - 9} width={44} height={20} rx={3} fill="#0b0d10" stroke={ST[tone]} />
            <text x={rowX[i]} y={Y.rows + 1} textAnchor="middle" fontSize={8.5} fill="#e2e8f0">
              Row {row}
            </text>
            <text x={rowX[i]} y={Y.rows + 9} textAnchor="middle" fontSize={7} fill="#94a3b8">
              {r.feeds === 2 ? 'A+B' : r.feeds === 1 ? 'ONE FEED' : 'NO POWER'}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

function Wire({ x1, y1, x2, y2, tone }: { x1: number; y1: number; x2: number; y2: number; tone: Tone }) {
  return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ST[tone]} strokeWidth={tone === 'off' ? 1.2 : 2} opacity={tone === 'off' ? 0.6 : 1} />
}

function Node({ x, y, label, sub, tone, w = 64, onClick }: { x: number; y: number; label: string; sub: string; tone: Tone; w?: number; onClick: () => void }) {
  return (
    <g className="cursor-pointer" onClick={onClick}>
      <rect x={x - w / 2} y={y - 9} width={w} height={20} rx={3} fill="#0b0d10" stroke={ST[tone]} strokeWidth={1.4} />
      <text x={x} y={y + 1} textAnchor="middle" fontSize={8.5} fill="#e2e8f0">
        {label}
      </text>
      <text x={x} y={y + 9} textAnchor="middle" fontSize={6.5} fill="#94a3b8">
        {sub}
      </text>
    </g>
  )
}

/* ───────── small pieces ───────── */

function Toggle({ ok, on, off, onClick }: { ok: boolean; on: string; off: string; onClick: () => void }) {
  return (
    <button className={`btn px-1.5 text-[11px] ${ok ? '' : 'border-red-400/50 bg-red-500/15 text-red-200'}`} onClick={onClick}>
      {ok ? on : off}
    </button>
  )
}

function Tr({ label, cells }: { label: string; cells: [string, Tone?][] }) {
  return (
    <tr>
      <td className="pr-1 font-sans text-slate-500">{label}</td>
      {cells.map(([v, tone], i) => (
        <td key={i} className={tone === 'crit' ? 'text-red-300' : tone === 'warn' ? 'text-amber-300' : 'text-slate-200'}>
          {v}
        </td>
      ))}
    </tr>
  )
}

function Kv({ k, v, dim }: { k: string; v: string; dim?: boolean }) {
  return (
    <>
      <span className={`whitespace-pre text-slate-500 ${dim ? 'opacity-70' : ''}`}>{k}</span>
      <span className={`num text-right ${dim ? 'text-slate-400' : 'text-slate-200'}`}>{v}</span>
    </>
  )
}

function Legend() {
  return (
    <div className="flex gap-3 text-[10px] text-slate-300">
      {(['A', 'B'] as const).map((S) => (
        <span key={S} className="flex items-center gap-1">
          <span className="h-0.5 w-3 rounded" style={{ background: SIDE_COLOR[S] }} />
          Side {S}
        </span>
      ))}
    </div>
  )
}

function Slider(props: { label: string; unit: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-28 text-slate-400">{props.label}</span>
      <input type="range" min={props.min} max={props.max} step={props.step} value={props.value} onChange={(e) => props.onChange(+e.target.value)} className="min-w-0 flex-1 accent-cyan-400" />
      <span className="num w-20 text-right">
        {props.value} {props.unit}
      </span>
    </label>
  )
}
