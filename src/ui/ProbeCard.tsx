import { readProbe, fmt, type Probe } from '../sim/probe'
import { useCooling } from '../sim/useCooling'
import { tempColor } from '../scene/flow'

export function ProbeCard({ probe }: { probe: Probe }) {
  const s = useCooling()
  const r = readProbe(s, probe)
  if (!r) return null
  const swatch = `#${tempColor(r.tempC).getHexString()}`
  return (
    <div className="panel p-4 text-xs">
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-full ring-1 ring-white/20" style={{ background: swatch }} />
        <h3 className="panel-h">Coolant at this point · live model</h3>
      </div>
      <p className="mt-1 text-sm text-slate-100">{r.title}</p>
      <p className="text-[11px] text-slate-500">{r.fluid}</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Big label="Temperature" value={`${fmt(r.tempC)} °C`} />
        <Big label="Flow" value={`${fmt(r.flowLpm, r.flowLpm < 10 ? 2 : 0)} L/min`} />
        <Big label="Velocity" value={`${fmt(r.velocity, 2)} m/s`} sub={`ID ${r.pipeIdMm} mm`} />
        <Big label="Pressure" value={r.pressureBar == null ? 'n/a' : `${fmt(r.pressureBar, 2)} bar(g)`} />
        <Big label="Heat carried" value={r.heatKw == null ? '—' : `${fmt(r.heatKw, r.heatKw < 10 ? 2 : 0)} kW`} />
      </div>
      {r.extra && (
        <dl className="mt-2 space-y-0.5">
          {r.extra.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-slate-500">{k}</dt>
              <dd className="num text-right text-slate-200">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {r.notes.map((n) => (
        <p key={n} className="mt-2 rounded border border-amber-400/25 bg-amber-400/5 p-1.5 text-[11px] text-amber-100/90">
          {n}
        </p>
      ))}
      <p className="mt-2 text-[10px] text-slate-500">
        Steady-state educational model. Velocity uses assumed pipe sizes; pressure excludes elevation head. Not an OEM-certified hydraulic calculation.
      </p>
    </div>
  )
}

export function Big({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'warn' | 'crit' }) {
  return (
    <div className={`rounded border px-2 py-1 ${tone === 'crit' ? 'border-red-400/40 bg-red-500/10' : tone === 'warn' ? 'border-amber-400/40 bg-amber-400/10' : 'border-white/10 bg-black/20'}`}>
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="num text-[13px] text-slate-100">{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  )
}
