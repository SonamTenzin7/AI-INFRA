import { useState } from 'react'
import { SYSTEMS } from '../data/hardware'
import { RACK_UNITS, type RackItem } from '../data/layout'
import { FLUIDS, type Fluid } from '../sim/coolant'
import { amps3ph } from '../sim/power'
import { rackBudget } from '../sim/rack'
import { useAppStore } from '../store/useAppStore'

/** Rack-level liquid limit: manifold + quick-disconnect rated flow (EDUCATIONAL ASSUMPTION). */
export const RACK_MANIFOLD_LPM = 180

interface Config {
  name: string
  b200: number
  b300: number
  tor: number
  dT: number
}

const PRESETS: Config[] = [
  { name: 'As built: B200 rack', b200: 8, b300: 0, tor: 1, dT: 10 },
  { name: 'As built: B300 rack', b200: 0, b300: 8, tor: 1, dT: 10 },
  { name: 'Lower density: 4 × B300', b200: 0, b300: 4, tor: 1, dT: 10 },
]

function items(c: Config): RackItem[] {
  const out: RackItem[] = []
  let u = 3
  for (let i = 0; i < c.b200; i++, u += 4) out.push({ id: `b200-${i}`, type: 'hgx-b200', u, height: 4 })
  for (let i = 0; i < c.b300; i++, u += 4) out.push({ id: `b300-${i}`, type: 'hgx-b300', u, height: 4 })
  for (let i = 0; i < c.tor; i++) out.push({ id: `tor-${i}`, type: 'tor-switch', u: 45 + i, height: 1 })
  out.push({ id: 'mgmt', type: 'mgmt-switch', u: 47, height: 1 })
  return out
}

/**
 * Build alternative racks and compare them side by side (budget values at 100 % load).
 * Separate B200 and B300 servers may share a rack; GPUs are never mixed inside one server.
 */
export function RackConfigurator() {
  const [cfgs, setCfgs] = useState<Config[]>(PRESETS)
  const fluidId = useAppStore((s) => s.cooling.fluidId)
  const cduKw = useAppStore((s) => s.cooling.cduCapacityKw)
  const rackCap = useAppStore((s) => s.alarmCfg.rackCapKw)
  const fluid = FLUIDS[fluidId]
  const update = (i: number, p: Partial<Config>) => setCfgs((cs) => cs.map((c, k) => (k === i ? { ...c, ...p } : c)))

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-[150px_repeat(3,1fr)] gap-x-3 gap-y-1 text-[11px]">
        <span />
        {cfgs.map((c, i) => (
          <input key={i} value={c.name} onChange={(e) => update(i, { name: e.target.value })} className="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-slate-100" />
        ))}
        <Lbl>HGX B200 servers (4U)</Lbl>
        {cfgs.map((c, i) => (
          <Stepper key={i} value={c.b200} min={0} max={10} onChange={(v) => update(i, { b200: v })} />
        ))}
        <Lbl>HGX B300 servers (4U)</Lbl>
        {cfgs.map((c, i) => (
          <Stepper key={i} value={c.b300} min={0} max={10} onChange={(v) => update(i, { b300: v })} />
        ))}
        <Lbl>Leaf switches (1U)</Lbl>
        {cfgs.map((c, i) => (
          <Stepper key={i} value={c.tor} min={0} max={2} onChange={(v) => update(i, { tor: v })} />
        ))}
        <Lbl>Coolant ΔT (K)</Lbl>
        {cfgs.map((c, i) => (
          <Stepper key={i} value={c.dT} min={5} max={15} onChange={(v) => update(i, { dT: v })} />
        ))}

        <div className="col-span-4 my-1 border-t border-white/10" />
        {(() => {
          const res = cfgs.map((c) => {
            const it = items(c)
            const b = rackBudget(it, c.dT, fluid as Fluid)
            const usedU = 2 + c.b200 * 4 + c.b300 * 4 + c.tor + 1 // 2U reserved at the bottom (U1–U2)
            const manifoldKw = (RACK_MANIFOLD_LPM / 60000) * fluid.rho * fluid.cp * c.dT / 1000
            const rowLiquid = b.liquidHeatKw * 8
            const feedA = amps3ph(b.powerKw)
            return { b, usedU, manifoldKw, rowLiquid, feedA }
          })
          const row = (label: string, f: (r: (typeof res)[number]) => [string, ('warn' | 'crit')?], note?: string) => (
            <>
              <Lbl note={note}>{label}</Lbl>
              {res.map((r, i) => {
                const [v, tone] = f(r)
                return (
                  <span key={i} className={`num ${tone === 'crit' ? 'text-red-300' : tone === 'warn' ? 'text-amber-300' : 'text-slate-100'}`}>
                    {tone === 'crit' ? '⛔ ' : tone === 'warn' ? '⚠ ' : ''}
                    {v}
                  </span>
                )
              })}
            </>
          )
          return (
            <>
              {row('GPUs', (r) => [`${r.b.gpuCount}`])}
              {row('Rack units used', (r) => [`${r.usedU} / ${RACK_UNITS} U`, r.usedU > RACK_UNITS ? 'crit' : undefined])}
              {row('Rack power (budget)', (r) => [`${r.b.powerKw.toFixed(1)} kW`, r.b.powerKw > rackCap ? 'crit' : r.b.powerKw > rackCap * 0.9 ? 'warn' : undefined], `vs ${rackCap} kW rack rating`)}
              {row('Per-feed current (2N)', (r) => [`${r.feedA.toFixed(0)} A`], 'each feed must carry the whole rack, 415 V')}
              {row('Heat to liquid / air', (r) => [`${r.b.liquidHeatKw.toFixed(1)} / ${r.b.airHeatKw.toFixed(1)} kW`])}
              {row('Coolant flow needed', (r) => [`${r.b.flowLpm.toFixed(0)} L/min`, r.b.flowLpm > RACK_MANIFOLD_LPM ? 'crit' : r.b.flowLpm > RACK_MANIFOLD_LPM * 0.9 ? 'warn' : undefined], `rack manifold rated ${RACK_MANIFOLD_LPM} L/min`)}
              {row('Rack-level cooling capacity', (r) => [`${r.manifoldKw.toFixed(0)} kW (${((r.b.liquidHeatKw / r.manifoldKw) * 100).toFixed(0)} % used)`, r.b.liquidHeatKw > r.manifoldKw ? 'crit' : undefined], 'manifold rated flow × ρ·cp·ΔT')}
              {row('Facility level: row of 8 → CDU', (r) => [`${r.rowLiquid.toFixed(0)} kW (${((r.rowLiquid / cduKw) * 100).toFixed(0)} %)`, r.rowLiquid > cduKw ? 'crit' : r.rowLiquid > cduKw * 0.9 ? 'warn' : undefined], `one ${cduKw} kW CDU per row`)}
              {row('GPUs per kW', (r) => [r.b.powerKw > 0 ? (r.b.gpuCount / r.b.powerKw).toFixed(3) : '—'])}
            </>
          )
        })()}
      </div>
      <p className="text-[10px] text-slate-500">
        Budget values at 100 % load from the spec data: {SYSTEMS['hgx-b200'].maxPowerKw.value} / {SYSTEMS['hgx-b300'].maxPowerKw.value} per server, {SYSTEMS['hgx-b200'].liquidFraction.value} to liquid. The
        rack manifold rating ({RACK_MANIFOLD_LPM} L/min) is an assumption: use your manifold and quick-disconnect datasheets. A rack can sit within its own limits while its row overloads the
        CDU, and the reverse. B200 and B300 servers can share a rack, but each server holds only one GPU type. The comparison does not change the racks in the hall.
      </p>
    </div>
  )
}

function Lbl({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <span className="text-slate-400" title={note}>
      {children}
      {note && <span className="block text-[9px] text-slate-600">{note}</span>}
    </span>
  )
}

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button className="btn px-1.5 py-0" disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span className="num w-6 text-center text-slate-100">{value}</span>
      <button className="btn px-1.5 py-0" disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  )
}
