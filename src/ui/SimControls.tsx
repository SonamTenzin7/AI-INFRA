import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useSim } from '../sim/engine'
import { useAppStore } from '../store/useAppStore'

/* Categorical slots 1–3 (dark steps), validated on the panel surface #0f1216. */
const SERIES = [
  { key: 'tS', name: 'TCS supply', color: '#338ced' },
  { key: 'tR', name: 'TCS return', color: '#e76624' },
  { key: 'gpuMax', name: 'GPU case (hottest)', color: '#00a888' },
] as const

export const AXIS = { fontSize: 10, fill: '#64748b' }
export const TOOLTIP_STYLE = { background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: 4, color: '#1e293b', fontSize: 11, boxShadow: '0 4px 12px rgb(15 23 42 / 0.12)' }
export const fmtT = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

/** Run/pause, speed, settle and operator resets: shared by the Cooling and Power tabs. */
export function ClockBar({ title = 'Transient simulation' }: { title?: string }) {
  const running = useSim((s) => s.running)
  const speed = useSim((s) => s.speed)
  const t = useSim((s) => s.snap.t)
  const anyShutdown = useSim((s) => s.snap.rows.some((r) => r.groups.some((g) => g.shutdown && !g.unpowered)))
  const anyTripped = useSim((s) => s.snap.power.buses.some((b) => b.tripped))
  const { setRunning, setSpeed, settle, resetGpus, resetBreakers } = useSim.getState()
  return (
    <>
      <div className="flex items-center justify-between">
        <h3 className="panel-h">{title}</h3>
        <span className="num text-slate-300">t = {fmtT(t)}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button className={`btn ${running ? 'btn-on' : ''}`} onClick={() => setRunning(!running)}>
          {running ? '❚❚ Pause' : '▶ Run'}
        </button>
        {[1, 10, 60].map((x) => (
          <button key={x} className={`btn ${speed === x ? 'btn-on' : ''}`} onClick={() => setSpeed(x)}>
            {x}×
          </button>
        ))}
        <button className="btn" title="Jump every node to the steady state for the current settings" onClick={settle}>
          Settle
        </button>
        {anyShutdown && (
          <button className="btn border-red-400/50 bg-red-500/15 text-red-100" onClick={resetGpus}>
            Reset GPUs
          </button>
        )}
        {anyTripped && (
          <button className="btn border-red-400/50 bg-red-500/15 text-red-100" onClick={resetBreakers}>
            Reset breakers
          </button>
        )}
      </div>
    </>
  )
}

export function EventLog() {
  const events = useSim((s) => s.snap.events)
  return (
    <>
      <h3 className="panel-h mt-1">Event log</h3>
      <ul className="max-h-36 space-y-0.5 overflow-y-auto text-[11px]">
        {[...events]
          .reverse()
          .slice(0, 30)
          .map((e, i) => (
            <li key={i} className="flex gap-2">
              <span className="num w-10 shrink-0 text-slate-500">{fmtT(e.t)}</span>
              <span className={e.level === 'critical' ? 'text-red-300' : e.level === 'warning' ? 'text-amber-300' : 'text-slate-400'}>
                {e.level === 'critical' ? '⛔ ' : e.level === 'warning' ? '⚠ ' : ''}
                {e.msg}
              </span>
            </li>
          ))}
      </ul>
    </>
  )
}

export function SimControls() {
  const history = useSim((s) => s.history)
  const throttleC = useAppStore((s) => s.cooling.gpuThrottleC)
  const [rowKey, setRowKey] = useState('1A')
  const data = history[rowKey] ?? []
  const last = data[data.length - 1]

  return (
    <section className="flex flex-col gap-2">
      <ClockBar />

      <div className="flex items-center gap-1">
        <span className="text-slate-500">Row</span>
        {['1A', '1B', '2A', '2B'].map((k) => (
          <button key={k} className={`btn px-1.5 py-0.5 text-[10px] ${rowKey === k ? 'btn-on' : ''}`} onClick={() => setRowKey(k)}>
            {k}
          </button>
        ))}
      </div>

      {/* legend (≥2 series) */}
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-300">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1">
            <span className="h-0.5 w-3 rounded" style={{ background: s.color }} />
            {s.name}
            {last && <span className="num text-slate-400">{last[s.key].toFixed(1)}</span>}
          </span>
        ))}
      </div>
      <div className="h-36">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 6, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="#0f172a12" vertical={false} />
            <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={fmtT} tick={AXIS} stroke="#0f172a40" />
            <YAxis tick={AXIS} stroke="#0f172a40" domain={['auto', 'auto']} unit="°" width={44} />
            <ReferenceLine y={throttleC} stroke="#64748b" strokeDasharray="3 3" label={{ value: 'throttle', fill: '#64748b', fontSize: 9, position: 'insideTopRight' }} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(v) => `t = ${fmtT(Number(v))}`}
              formatter={(v) => `${Number(v).toFixed(2)} °C`}
            />
            {SERIES.map((s) => (
              <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="text-[10px] text-slate-500">TCS flow, L/min</div>
      <div className="h-16">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 2, right: 6, bottom: 0, left: -18 }}>
            <CartesianGrid stroke="#0f172a12" vertical={false} />
            <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={fmtT} tick={AXIS} stroke="#0f172a40" hide />
            <YAxis tick={AXIS} stroke="#0f172a40" domain={[0, 'auto']} width={44} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(v) => `t = ${fmtT(Number(v))}`}
              formatter={(v) => `${Number(v).toFixed(0)} L/min`}
            />
            <Line dataKey="flow" name="TCS flow" stroke="#338ced" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {last && last.throttle < 0.98 && (
        <p className={`rounded border p-1.5 text-[11px] ${last.throttle === 0 ? 'border-red-400/40 bg-red-500/10 text-red-100' : 'border-amber-400/40 bg-amber-400/10 text-amber-100'}`}>
          {last.throttle === 0 ? '⛔ GPUs in this row have shut down' : `⚠ GPU clocks throttled to ${(last.throttle * 100).toFixed(0)} %`}
        </p>
      )}

      <EventLog />
    </section>
  )
}
