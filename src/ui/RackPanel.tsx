import { useMemo, useState } from 'react'
import { NETWORK_ITEMS, SYSTEMS } from '../data/hardware'
import type { RackDef } from '../data/layout'
import { FLUIDS, type Fluid } from '../sim/coolant'
import { isServer, rackBudget } from '../sim/rack'
import { useAppStore } from '../store/useAppStore'
import { StatusBadge } from './SpecCard'

export function RackPanel({ rack }: { rack: RackDef }) {
  const doorOpen = useAppStore((s) => s.doorOpen)
  const toggleDoor = useAppStore((s) => s.toggleDoor)
  const pullItem = useAppStore((s) => s.pullItem)
  const inspect = useAppStore((s) => s.inspect)
  const [dT, setDT] = useState(10)
  const [fluidId, setFluidId] = useState<Fluid['id']>('pg25')
  const fluid = FLUIDS[fluidId]
  const b = useMemo(() => rackBudget(rack.items, dT, fluid), [rack, dT, fluid])
  const items = [...rack.items].sort((a, c) => c.u - a.u)

  return (
    <div className="panel p-4 text-xs">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="panel-h">Rack {rack.label} · Pod {rack.pod}</h3>
          <p className="mt-0.5 text-sm text-slate-100">
            {rack.kind === 'mixed' ? 'Shared rack: separate B200 and B300 servers' : rack.kind === 'b200' ? 'HGX B200 rack' : 'HGX B300 rack'}
          </p>
        </div>
        <button className={`btn ${doorOpen ? 'btn-on' : ''}`} onClick={toggleDoor}>
          {doorOpen ? 'Close door' : 'Open door'}
        </button>
      </div>

      {rack.kind === 'mixed' && (
        <p className="mt-2 rounded border border-amber-400/25 bg-amber-400/5 p-2 text-[11px] leading-snug text-amber-100/90">
          Each server here is a complete HGX system with 8 identical GPUs. Putting B200 servers and B300 servers in the same rack is allowed if the rack's power, cooling and network
          budgets cover both. Mixing B200 and B300 GPUs inside one HGX server is a different thing: it is not a standard configuration and would need explicit OEM validation.
        </p>
      )}

      <h4 className="panel-h mt-3 mb-1">Contents (48U) · click to slide out</h4>
      <div className="divide-y divide-white/5 rounded border border-white/10">
        {items.map((it) => {
          const server = isServer(it.type)
          const name = server ? SYSTEMS[it.type as 'hgx-b200'].name : NETWORK_ITEMS[it.type as 'tor-switch'].name
          return (
            <button
              key={it.id}
              className="flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-white/5"
              onClick={() => (server ? pullItem(it.id) : inspect(it.type, `${rack.label} · U${it.u}`))}
            >
              <span className="num w-14 text-slate-500">
                U{it.u}
                {it.height > 1 ? `–${it.u + it.height - 1}` : ''}
              </span>
              <span className="h-2 w-2 rounded-full" style={{ background: server ? SYSTEMS[it.type as 'hgx-b200'].accent : '#4fb3ff' }} />
              <span className="flex-1 text-slate-300">{name}</span>
            </button>
          )
        })}
      </div>

      <h4 className="panel-h mt-3 mb-1">Rack budget · educational model</h4>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        <Metric label="GPUs" value={`${b.gpuCount}`} sub={`${b.b200Servers}× B200 · ${b.b300Servers}× B300 servers`} />
        <Metric label="Space used" value={`${b.usedU} / ${b.totalU} U`} sub={`${Math.round((b.usedU / b.totalU) * 100)} % utilisation`} />
        <Metric label="IT power (max)" value={`${b.powerKw.toFixed(1)} kW`} sub="= total heat load" />
        <Metric label="Heat → liquid" value={`${b.liquidHeatKw.toFixed(1)} kW`} sub="cold plates (80 % assumed)" />
        <Metric label="Heat → air" value={`${b.airHeatKw.toFixed(1)} kW`} sub="DIMMs, NICs, PSUs, switches" />
        <Metric label="Coolant flow needed" value={`${b.flowLpm.toFixed(0)} L/min`} sub={`at ΔT ${dT} K, ${fluid.id.toUpperCase()}`} />
      </div>

      <div className="mt-3 space-y-2 rounded border border-white/10 bg-black/20 p-2">
        <label className="flex items-center gap-2">
          <span className="w-24 text-slate-400">Coolant ΔT</span>
          <input type="range" min={4} max={16} step={0.5} value={dT} onChange={(e) => setDT(+e.target.value)} className="flex-1 accent-cyan-400" />
          <span className="num w-12 text-right">{dT.toFixed(1)} K</span>
        </label>
        <label className="flex items-center gap-2">
          <span className="w-24 text-slate-400">Coolant</span>
          <select value={fluidId} onChange={(e) => setFluidId(e.target.value as Fluid['id'])} className="flex-1 rounded border border-white/10 bg-slate-900 px-1 py-0.5">
            {Object.values(FLUIDS).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <p className="num text-[11px] leading-snug text-slate-400">
          V̇ = Q / (ρ·cp·ΔT) = {(b.liquidHeatKw * 1000).toFixed(0)} W / ({fluid.rho} kg/m³ × {fluid.cp} J/kg·K × {dT} K) × 60 000 ={' '}
          <span className="text-cyan-200">{b.flowLpm.toFixed(1)} L/min</span>
        </p>
        <p className="text-[10px] text-slate-500">{fluid.note}.</p>
      </div>

      <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
        Server power: DGX reference maxima <StatusBadge status="reported" /> · liquid-capture fraction <StatusBadge status="assumption" />
        <br />
        Rack-level limits (manifold and quick-disconnect ratings) and facility-level limits (CDU capacity, facility water, heat rejection) are separate. Stages 3–6 model both.
      </p>
    </div>
  )
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="num text-sm text-slate-100">{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  )
}
