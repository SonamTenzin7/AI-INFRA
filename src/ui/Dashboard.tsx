import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { RACKS } from '../data/layout'

const PLANT_SHOT = { pos: [11.3, 2.7, 1.0] as [number, number, number], target: [8.3, 1.0, 5.0] as [number, number, number] }
import { DEFAULT_ALARM_CFG, gpuUtilPct, requiredFlowLpm, type Alarm, type AlarmLocation, type AlarmSource } from '../sim/alarms'
import { ASSUME } from '../sim/cooling'
import { useSim, type SiteSample } from '../sim/engine'
import { tankLevel } from '../sim/thermal'
import { useAppStore, type DashTab } from '../store/useAppStore'
import { AXIS, TOOLTIP_STYLE, fmtT } from './SimControls'
import { RackConfigurator } from './RackConfigurator'
import { useLeftInset } from './layout'

/* Categorical slots 1–4 (dark steps), validated together on #0f1216. */
const C = { sup: '#338ced', ret: '#e76624', gpu: '#00a888', cpu: '#d28e05' }
type Tone = 'warn' | 'crit' | undefined

/** Navigate to the equipment an alarm points at. */
export function useGoTo() {
  const st = useAppStore.getState
  return (loc?: AlarmLocation) => {
    if (!loc) return
    const s = st()
    if (loc.kind === 'rack') s.selectRack(loc.id)
    else if (loc.kind === 'cdu') s.selectCdu(loc.id)
    else if (loc.kind === 'plant') {
      if (s.leftTab !== 'faults') s.setLeftTab('cooling')
      s.inspect('chiller', 'Facility water plant')
      s.flyTo(PLANT_SHOT)
    } else {
      if (s.leftTab !== 'faults') s.setLeftTab('power')
      s.inspect(loc.equip === 'lv' ? 'switchgear' : loc.equip === 'gen' ? 'generator' : loc.equip, `Side ${loc.side}${loc.row ? ` · row ${loc.row}` : ''}`, {
        kind: 'pwr',
        equip: loc.equip,
        side: loc.side,
        row: loc.row,
      })
    }
  }
}

export function Dashboard() {
  const open = useAppStore((s) => s.dashOpen)
  const tab = useAppStore((s) => s.dashTab)
  const openDash = useAppStore((s) => s.openDash)
  const close = useAppStore((s) => s.closeDash)
  const alarms = useSim((s) => s.snap.alarms.active)
  const left = useLeftInset()
  if (!open) return null
  const crit = alarms.filter((a) => a.severity === 'critical' && a.clearedT === null).length
  const warn = alarms.filter((a) => a.severity === 'warning' && a.clearedT === null).length
  return (
    <div style={{ left }} className="panel absolute right-[404px] bottom-3 z-20 flex h-[46vh] min-h-[380px] flex-col p-3 text-xs">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="panel-h">Engineering dashboard · live</h3>
        <div className="ml-3 flex gap-1 rounded border border-white/10 bg-black/20 p-0.5">
          {(['overview', 'rows', 'racks', 'alarms'] as DashTab[]).map((t) => (
            <button key={t} className={`rounded px-2 py-0.5 capitalize ${tab === t ? 'bg-cyan-400/15 text-cyan-100' : 'text-slate-400 hover:text-slate-200'}`} onClick={() => openDash(t)}>
              {t === 'alarms' ? `Alarms (${crit + warn})` : t === 'racks' ? 'Rack configurator' : t}
            </button>
          ))}
        </div>
        <button className="btn ml-auto px-1.5 py-0.5" title="Close dashboard (G)" onClick={close}>
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{tab === 'overview' ? <Overview /> : tab === 'rows' ? <Rows /> : tab === 'racks' ? <RackConfigurator /> : <Alarms />}</div>
    </div>
  )
}

/* ───────── overview: KPI tiles + charts ───────── */

function Overview() {
  const snap = useSim((s) => s.snap)
  const hist = useSim((s) => s.siteHistory)
  const cp = useAppStore((s) => s.cooling)
  const cfg = useAppStore((s) => s.alarmCfg)
  const alarms = snap.alarms.active.filter((a) => a.clearedT === null)
  const toneOf = (...src: AlarmSource[]): Tone => {
    const m = alarms.filter((a) => src.includes(a.source))
    return m.some((a) => a.severity === 'critical') ? 'crit' : m.length ? 'warn' : undefined
  }
  const groups = snap.rows.flatMap((r) => r.groups)
  const gpus = groups.reduce((n, g) => n + g.gpus, 0)
  const gpuMax = Math.max(...groups.map((g) => g.caseC))
  const gpuAvg = groups.reduce((x, g) => x + g.caseC * g.gpus, 0) / gpus
  const cpuMax = Math.max(...groups.map((g) => g.cpuC))
  const flow = snap.rows.reduce((x, r) => x + r.flowLpm, 0)
  const tSup = flow > 0 ? snap.rows.reduce((x, r) => x + r.tS * r.flowLpm, 0) / flow : NaN
  const tRet = flow > 0 ? snap.rows.reduce((x, r) => x + r.tR * r.flowLpm, 0) / flow : NaN
  const liquid = snap.rows.reduce((x, r) => x + r.qLiquidKw, 0)
  const need = snap.rows.reduce((x, r) => x + requiredFlowLpm(r.qLiquidKw, cp), 0)
  const running = snap.rows.reduce((n, r) => n + r.pumps.filter((p) => p.running).length, 0)
  const cduMax = Math.max(...snap.rows.map((r) => r.qLiquidKw / cp.cduCapacityKw)) * 100
  const rackKw = Object.values(snap.power.racks).map((r) => r.kw[0] + r.kw[1])
  const rackMax = Math.max(0, ...rackKw)
  const pw = snap.power.totals
  const cap = cp.cduCapacityKw * snap.rows.length
  const util = gpuUtilPct(snap)

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-6 gap-1.5">
        <Tile label="GPU utilisation" value={`${util.toFixed(0)} %`} sub={`${gpus} GPUs · load ${cp.itLoadPct} %`} tone={util < cp.itLoadPct * 0.98 ? 'warn' : undefined} />
        <Tile label="GPU temp max / avg" value={`${gpuMax.toFixed(1)} °C`} sub={`avg ${gpuAvg.toFixed(1)} · warn ${cfg.gpuWarnC}`} tone={toneOf('GPU')} />
        <Tile label="CPU temp max" value={`${cpuMax.toFixed(1)} °C`} sub={`warn ${cfg.cpuWarnC} · crit ${cfg.cpuCritC}`} tone={toneOf('CPU')} />
        <Tile label="Rack power max" value={`${rackMax.toFixed(1)} kW`} sub={`${((rackMax / cfg.rackCapKw) * 100).toFixed(0)} % of ${cfg.rackCapKw} kW · IT ${(pw.itKw / 1000).toFixed(2)} MW`} tone={toneOf('Rack power')} />
        <Tile label="Coolant inlet (supply)" value={Number.isNaN(tSup) ? '—' : `${tSup.toFixed(1)} °C`} sub={`setpoint ${cp.tcsSupplySetC} °C`} tone={toneOf('Coolant')} />
        <Tile label="Coolant return" value={Number.isNaN(tRet) ? '—' : `${tRet.toFixed(1)} °C`} sub={Number.isNaN(tRet) ? 'no flow' : `ΔT ${(tRet - tSup).toFixed(1)} K`} tone={toneOf('Coolant')} />
        <Tile label="Coolant flow (4 loops)" value={`${flow.toFixed(0)} L/min`} sub={`${need > 0 ? ((flow / need) * 100).toFixed(0) : '—'} % of need at ${ASSUME.designDeltaTK} K ΔT`} tone={toneOf('Coolant', 'Leak')} />
        <Tile label="Pump speed" value={`${cp.pumpSpeedPct} %`} sub={`${running} of 8 pumps running · ${((cp.pumpSpeedPct / 100) * ASSUME.pumpMaxRpm).toFixed(0)} rpm`} tone={toneOf('Pump')} />
        <Tile label="CDU utilisation max" value={`${cduMax.toFixed(0)} %`} sub={`of ${cp.cduCapacityKw} kW per CDU`} tone={toneOf('CDU')} />
        <Tile label="Cooling capacity" value={`${(liquid / 1000).toFixed(2)} / ${(cap / 1000).toFixed(1)} MW`} sub={`liquid heat / CDU rating (${((liquid / cap) * 100).toFixed(0)} %)`} />
        <Tile label="PUE" value={pw.pue == null ? '—' : pw.pue.toFixed(3)} sub={`facility ${(pw.facilityKw / 1000).toFixed(2)} MW`} tone={toneOf('Electrical')} />
        <Tile
          label="Active alarms"
          value={`${alarms.filter((a) => a.severity === 'critical').length} crit · ${alarms.filter((a) => a.severity === 'warning').length} warn`}
          sub={`${snap.alarms.active.filter((a) => a.ackT === null).length} unacknowledged`}
          tone={alarms.some((a) => a.severity === 'critical') ? 'crit' : alarms.length ? 'warn' : undefined}
        />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Chart
          title="Temperatures, °C"
          data={hist}
          series={[
            ['tSup', 'Coolant supply', C.sup],
            ['tRet', 'Coolant return', C.ret],
            ['gpuMax', 'GPU max', C.gpu],
            ['cpuMax', 'CPU max', C.cpu],
          ]}
          unit="°C"
          refY={cfg.gpuWarnC}
          refLabel="GPU warn"
        />
        <Chart title="Coolant flow, all loops, L/min" data={hist} series={[['flow', 'Flow', C.sup]]} unit="L/min" digits={0} zero />
        <Chart
          title="Power, kW"
          data={hist}
          series={[
            ['itKw', 'IT', C.sup],
            ['facKw', 'Facility', C.ret],
          ]}
          unit="kW"
          digits={0}
          zero
        />
        <Chart title="GPU utilisation, %" data={hist} series={[['util', 'Utilisation', C.gpu]]} unit="%" digits={0} domain={[0, 110]} />
        <Chart title="CDU utilisation (highest row), %" data={hist} series={[['cduMax', 'CDU max', C.sup]]} unit="%" digits={0} zero refY={100} refLabel="rating" />
        <Chart title="PUE" data={hist} series={[['pue', 'PUE', C.ret]]} unit="" digits={3} domain={[1, 'auto']} />
      </div>
      <p className="text-[10px] text-slate-500">
        GPU utilisation here is the delivered fraction: IT load × clock fraction, after thermal throttling or power capping, and 0 for GPUs that are off. It is not a CUDA kernel
        occupancy metric. Rack rating and all alarm thresholds are adjustable under Alarms → Thresholds.
      </p>
    </div>
  )
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: Tone }) {
  return (
    <div className={`rounded border px-2 py-1 ${tone === 'crit' ? 'border-red-400/50 bg-red-500/10' : tone === 'warn' ? 'border-amber-400/50 bg-amber-400/10' : 'border-white/10 bg-black/20'}`}>
      <div className="flex items-center gap-1 text-[10px] text-slate-400">
        {tone && <span className={tone === 'crit' ? 'text-red-300' : 'text-amber-300'}>{tone === 'crit' ? '⛔' : '⚠'}</span>}
        {label}
      </div>
      <div className="num text-[14px] leading-tight text-slate-50">{value}</div>
      {sub && <div className="truncate text-[10px] text-slate-500">{sub}</div>}
    </div>
  )
}

type Key = Exclude<keyof SiteSample, 't'>
function Chart(props: {
  title: string
  data: SiteSample[]
  series: [Key, string, string][]
  unit: string
  digits?: number
  zero?: boolean
  domain?: [number | 'auto', number | 'auto']
  refY?: number
  refLabel?: string
}) {
  const last = props.data[props.data.length - 1]
  const d = props.digits ?? 1
  return (
    <div className="flex flex-col">
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] text-slate-400">{props.title}</span>
      </div>
      {props.series.length > 1 && (
        <div className="flex flex-wrap gap-x-2 text-[10px] text-slate-300">
          {props.series.map(([k, n, c]) => (
            <span key={k} className="flex items-center gap-1">
              <span className="h-0.5 w-3 rounded" style={{ background: c }} />
              {n}
              {last && last[k] != null && <span className="num text-slate-400">{(last[k] as number).toFixed(d)}</span>}
            </span>
          ))}
        </div>
      )}
      {props.series.length === 1 && last && <span className="num text-[11px] text-slate-200">{last[props.series[0][0]] == null ? '—' : (last[props.series[0][0]] as number).toFixed(d) + ' ' + props.unit}</span>}
      <div className="h-24">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={props.data} margin={{ top: 4, right: 6, bottom: 0, left: -12 }}>
            <CartesianGrid stroke="#ffffff12" vertical={false} />
            <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={fmtT} tick={AXIS} stroke="#ffffff22" />
            <YAxis tick={AXIS} stroke="#ffffff22" domain={props.domain ?? [props.zero ? 0 : 'auto', 'auto']} width={44} tickFormatter={(v) => Number(v).toFixed(d > 1 ? 2 : 0)} />
            {props.refY != null && (
              <ReferenceLine y={props.refY} stroke="#9c9c9c" strokeDasharray="3 3" label={{ value: props.refLabel, fill: '#9c9c9c', fontSize: 9, position: 'insideTopRight' }} />
            )}
            <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(v) => `t = ${fmtT(Number(v))}`} formatter={(v) => (v == null ? '—' : `${Number(v).toFixed(d)} ${props.unit}`)} />
            {props.series.map(([k, n, c]) => (
              <Line key={k} dataKey={k} name={n} stroke={c} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/* ───────── rows: per-loop table + rack power map ───────── */

function Rows() {
  const snap = useSim((s) => s.snap)
  const cp = useAppStore((s) => s.cooling)
  const cfg = useAppStore((s) => s.alarmCfg)
  const rating = useAppStore((s) => s.elec.buswayRatingA)
  const goTo = useGoTo()
  return (
    <div className="flex flex-col gap-3">
      <table className="w-full text-[11px]">
        <thead className="text-left text-slate-500">
          <tr>
            {['Row', 'GPU max', 'CPU max', 'Util', 'Supply → return', 'Flow / need', 'Pumps', 'CDU', 'Tank', 'Leak', 'Busway A / B', 'Feeds'].map((h) => (
              <th key={h} className="font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="num">
          {snap.rows.map((r) => {
            const gpuMax = Math.max(...r.groups.map((g) => g.caseC))
            const cpuMax = Math.max(...r.groups.map((g) => g.cpuC))
            const n = r.groups.reduce((x, g) => x + g.gpus, 0)
            const util = (r.groups.reduce((x, g) => x + (g.shutdown || g.unpowered ? 0 : g.gpus * (g.powerW / g.nominalW)), 0) / n) * 100
            const need = requiredFlowLpm(r.qLiquidKw, cp)
            const cdu = (r.qLiquidKw / cp.cduCapacityKw) * 100
            const lvl = tankLevel(r) * 100
            const bus = (['A', 'B'] as const).map((S) => snap.power.buses.find((b) => b.key === `${r.key}:${S}`)!)
            const feeds = snap.power.supply[r.key]?.feeds ?? 2
            const cls = (t: Tone) => (t === 'crit' ? 'text-red-300' : t === 'warn' ? 'text-amber-300' : 'text-slate-200')
            return (
              <tr key={r.key} className="cursor-pointer hover:bg-white/5" onClick={() => goTo({ kind: 'cdu', id: `CDU-P${r.pod}${r.row}` })}>
                <td className="font-sans text-slate-300">{r.key}</td>
                <td className={cls(gpuMax >= cfg.gpuCritC ? 'crit' : gpuMax >= cfg.gpuWarnC ? 'warn' : undefined)}>{gpuMax.toFixed(1)} °C</td>
                <td className={cls(cpuMax >= cfg.cpuCritC ? 'crit' : cpuMax >= cfg.cpuWarnC ? 'warn' : undefined)}>{cpuMax.toFixed(1)} °C</td>
                <td>{util.toFixed(0)} %</td>
                <td>
                  {r.tS.toFixed(1)} → {r.tR.toFixed(1)}
                </td>
                <td className={cls(r.flowLpm < 1 ? 'crit' : need > 0 && r.flowLpm / need < cfg.flowWarnRatio ? 'warn' : undefined)}>
                  {r.flowLpm.toFixed(0)} / {need.toFixed(0)}
                </td>
                <td className={cls(!r.pumps[0].available && !r.pumps[1].available ? 'crit' : !r.pumps[0].available || !r.pumps[1].available ? 'warn' : undefined)}>
                  {r.pumps.map((p, i) => `${i ? 'B' : 'A'}:${p.running ? 'run' : p.available ? 'stby' : 'FAIL'}`).join(' ')}
                </td>
                <td className={cls(cdu > 100 ? 'crit' : cdu >= cfg.cduWarnPct ? 'warn' : undefined)}>{cdu.toFixed(0)} %</td>
                <td className={cls(r.lowLevelTrip ? 'crit' : lvl < 30 ? 'warn' : undefined)}>{lvl.toFixed(0)} %</td>
                <td className={cls(r.leakDetected ? 'crit' : undefined)}>{r.leakDetected ? `${r.leakedL.toFixed(1)} L` : '—'}</td>
                <td>
                  {bus.map((b, i) => (
                    <span key={i} className={cls(b.tripped || b.amps > rating ? 'crit' : !b.live ? 'warn' : b.amps / rating >= cfg.busWarnPct / 100 ? 'warn' : undefined)}>
                      {i ? ' / ' : ''}
                      {b.tripped ? 'TRIP' : b.live ? `${b.amps.toFixed(0)}` : 'dead'}
                    </span>
                  ))}{' '}
                  A
                </td>
                <td className={cls(feeds === 0 ? 'crit' : feeds === 1 ? 'warn' : undefined)}>{feeds === 2 ? 'A+B' : feeds === 1 ? 'one' : 'none'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <div>
        <h4 className="panel-h mb-1">Rack power map · kW (rating {cfg.rackCapKw} kW) · click to inspect</h4>
        <div className="flex flex-col gap-1">
          {snap.rows.map((r) => (
            <div key={r.key} className="flex items-center gap-1">
              <span className="w-6 text-slate-500">{r.key}</span>
              {RACKS.filter((k) => `${k.pod}${k.row}` === r.key).map((k) => {
                const p = snap.power.racks[k.id]
                const kw = p ? p.kw[0] + p.kw[1] : 0
                const pct = (kw / cfg.rackCapKw) * 100
                const tone: Tone = pct >= 100 ? 'crit' : pct >= cfg.rackWarnPct ? 'warn' : undefined
                return (
                  <button
                    key={k.id}
                    onClick={() => goTo({ kind: 'rack', id: k.id })}
                    title={`Rack ${k.label}: ${kw.toFixed(1)} kW (${pct.toFixed(0)} %) · feed A ${p?.kw[0].toFixed(1)} kW, B ${p?.kw[1].toFixed(1)} kW`}
                    className={`num flex-1 rounded border px-1 py-0.5 text-left ${tone === 'crit' ? 'border-red-400/50 bg-red-500/15' : tone === 'warn' ? 'border-amber-400/50 bg-amber-400/10' : 'border-white/10 bg-black/20 hover:bg-white/5'}`}
                  >
                    <div className="text-[9px] text-slate-500">
                      {k.label}
                      {k.kind === 'mixed' ? ' mix' : ''}
                    </div>
                    <div className="text-[11px] text-slate-100">{kw.toFixed(1)}</div>
                    {/* bar = share of rack rating */}
                    <div className="mt-0.5 h-1 rounded bg-white/10">
                      <div className="h-1 rounded bg-slate-300" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <p className="mt-1 text-[10px] text-slate-500">
          <b className="text-slate-400">Rack level vs facility level:</b> a rack's limit is its own rating: power feed, manifold and quick-disconnect flow. Facility cooling capacity is set by
          the CDUs ({cp.cduCapacityKw} kW each, one per row) and, upstream of them, the heat-rejection plant. A row can be within its CDU rating while one rack is over its own rating,
          and the reverse.
        </p>
      </div>
    </div>
  )
}

/* ───────── alarms: active, history, thresholds ───────── */

function Alarms() {
  const active = useSim((s) => s.snap.alarms.active)
  const history = useSim((s) => s.snap.alarms.history)
  const { ack, ackAll } = useSim.getState()
  const goTo = useGoTo()
  const sorted = [...active].sort((a, b) => (a.severity === b.severity ? b.raisedT - a.raisedT : a.severity === 'critical' ? -1 : 1))
  return (
    <div className="grid grid-cols-[1fr_260px] gap-4">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center justify-between">
          <h4 className="panel-h">
            Active: {active.filter((a) => a.clearedT === null).length} live
            {active.some((a) => a.clearedT !== null) ? ` + ${active.filter((a) => a.clearedT !== null).length} cleared, awaiting ack` : ''}
          </h4>
          <button className="btn px-1.5 py-0.5 text-[10px]" disabled={!active.some((a) => a.ackT === null)} onClick={ackAll}>
            Acknowledge all
          </button>
        </div>
        {sorted.length === 0 && <p className="text-slate-500">No active alarms. Try the Cooling or Power tab: trip a pump, start a leak or cut the utility.</p>}
        <ul className="flex flex-col gap-1">
          {sorted.map((a) => (
            <AlarmRow key={a.id} a={a} onAck={() => ack(a.id)} onGo={() => goTo(a.location)} />
          ))}
        </ul>
        <h4 className="panel-h mt-2">History</h4>
        <ul className="flex flex-col gap-0.5 text-[11px] text-slate-500">
          {history.slice(0, 30).map((a, i) => (
            <li key={i} className="flex gap-2">
              <span className="num w-24 shrink-0">
                {fmtT(a.raisedT)}–{a.clearedT != null ? fmtT(a.clearedT) : ''}
              </span>
              <span className={a.severity === 'critical' ? 'text-red-300/70' : 'text-amber-300/70'}>{a.severity === 'critical' ? 'CRIT' : 'WARN'}</span>
              <span className="truncate">{a.message}</span>
            </li>
          ))}
          {history.length === 0 && <li>Cleared, acknowledged alarms appear here.</li>}
        </ul>
      </div>
      <Thresholds />
    </div>
  )
}

function AlarmRow({ a, onAck, onGo }: { a: Alarm; onAck: () => void; onGo: () => void }) {
  const crit = a.severity === 'critical'
  const unack = a.ackT === null
  const cleared = a.clearedT !== null
  return (
    <li
      className={`flex items-start gap-2 rounded border px-2 py-1 ${
        cleared ? 'border-white/10 bg-black/20 opacity-70' : crit ? 'border-red-400/50 bg-red-500/10' : 'border-amber-400/50 bg-amber-400/10'
      } ${unack && !cleared ? 'alarm-flash' : ''}`}
    >
      <span className={`mt-px w-12 shrink-0 text-[10px] font-semibold ${crit ? 'text-red-300' : 'text-amber-300'}`}>{crit ? '⛔ CRIT' : '⚠ WARN'}</span>
      <div className="min-w-0 flex-1">
        <div className="text-slate-100">{a.message}</div>
        <div className="text-[10px] text-slate-500">
          {a.source} · raised {fmtT(a.raisedT)}
          {cleared ? ` · cleared ${fmtT(a.clearedT!)} (return to normal, not acknowledged)` : ''}
          {!unack ? ` · acknowledged ${fmtT(a.ackT!)}` : ''}
        </div>
      </div>
      {a.location && (
        <button className="btn px-1.5 py-0.5 text-[10px]" onClick={onGo}>
          Go to
        </button>
      )}
      {unack && (
        <button className="btn px-1.5 py-0.5 text-[10px]" onClick={onAck}>
          Ack
        </button>
      )}
    </li>
  )
}

function Thresholds() {
  const cfg = useAppStore((s) => s.alarmCfg)
  const set = useAppStore((s) => s.setAlarmCfg)
  const reset = useAppStore((s) => s.resetAlarmCfg)
  const rows: [keyof typeof cfg, string, number, number, number, string][] = [
    ['gpuWarnC', 'GPU warning', 50, 100, 1, '°C'],
    ['gpuCritC', 'GPU critical', 55, 105, 1, '°C'],
    ['cpuWarnC', 'CPU warning', 50, 100, 1, '°C'],
    ['cpuCritC', 'CPU critical', 55, 105, 1, '°C'],
    ['flowWarnRatio', 'Flow warn below', 0.5, 1.5, 0.05, '× need'],
    ['flowCritRatio', 'Flow crit below', 0.2, 1, 0.05, '× need'],
    ['rackCapKw', 'Rack rating', 60, 200, 5, 'kW'],
    ['rackWarnPct', 'Rack warn at', 50, 100, 1, '%'],
    ['cduWarnPct', 'CDU warn at', 50, 100, 1, '%'],
    ['busWarnPct', 'Busway warn at', 50, 100, 1, '%'],
    ['onDelayS', 'On-delay', 0, 10, 0.5, 's'],
  ]
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <h4 className="panel-h">Thresholds</h4>
        <button className="btn px-1.5 py-0.5 text-[10px]" onClick={reset}>
          Defaults
        </button>
      </div>
      {rows.map(([k, label, min, max, step, unit]) => (
        <label key={k} className="flex items-center gap-1.5">
          <span className="w-24 shrink-0 text-slate-400">{label}</span>
          <input type="range" min={min} max={max} step={step} value={cfg[k]} onChange={(e) => set({ [k]: +e.target.value })} className="min-w-0 flex-1 accent-cyan-400" />
          <span className="num w-16 text-right">
            {cfg[k]} {unit}
          </span>
        </label>
      ))}
      <p className="text-[10px] text-slate-500">
        Educational defaults (GPU {DEFAULT_ALARM_CFG.gpuWarnC}/{DEFAULT_ALARM_CFG.gpuCritC} °C, CPU {DEFAULT_ALARM_CFG.cpuWarnC}/{DEFAULT_ALARM_CFG.cpuCritC} °C, rack{' '}
        {DEFAULT_ALARM_CFG.rackCapKw} kW). These are not NVIDIA or Intel limits. Set your site's values from the OEM documentation. The on-delay stops brief excursions from raising
        alarms.
      </p>
    </div>
  )
}
