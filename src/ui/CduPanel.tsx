import { fmt } from '../sim/probe'
import { useCooling, useSteadyCooling } from '../sim/useCooling'
import { useAppStore } from '../store/useAppStore'
import { Big } from './ProbeCard'

const PARTS: [string, string][] = [
  ['cdu-pump', 'Pumps A/B'],
  ['cdu-hx', 'Plate heat exchanger'],
  ['cdu-filter', 'Filter'],
  ['cdu-expansion', 'Expansion tank'],
  ['cdu-valve', 'FWS control valve'],
  ['cdu-controller', 'Controller & sensors'],
]

const STATUS = {
  ok: ['Normal', 'text-emerald-300 border-emerald-400/40'],
  'over-capacity': ['Load above CDU rating', 'text-amber-300 border-amber-400/40'],
  'setpoint-lost': ['Supply setpoint not held', 'text-amber-300 border-amber-400/40'],
  'no-flow': ['NO FLOW', 'text-red-300 border-red-400/50'],
} as const

export function CduPanel({ rowKey }: { rowKey: string }) {
  const s = useCooling()
  const r = s.byRow[rowKey]
  const st = useSteadyCooling().byRow[rowKey]
  const to = (v: number, d = 1) => `settles at ${fmt(v, d)}`
  const open = useAppStore((st) => st.cduOpen)
  const toggle = useAppStore((st) => st.toggleCduDoor)
  const inspect = useAppStore((st) => st.inspect)
  const key = useAppStore((st) => st.inspectKey)
  const setTab = useAppStore((st) => st.setLeftTab)
  const [label, cls] = STATUS[r.status]

  return (
    <div className="panel p-4 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="panel-h">In-row CDU · Pod {r.pod} row {r.row}</h3>
          <p className="mt-0.5 text-sm text-slate-100">{r.cduId}</p>
          <span className={`mt-1 inline-block rounded border px-1.5 py-px text-[10px] uppercase ${cls}`}>{label}</span>
        </div>
        <button className={`btn ${open ? 'btn-on' : ''}`} onClick={toggle}>
          {open ? 'Close door' : 'Open door'}
        </button>
      </div>

      <h4 className="panel-h mt-3 mb-1">Duty</h4>
      <div className="grid grid-cols-3 gap-2">
        <Big label="Heat load (liquid)" value={`${r.loadKw.toFixed(0)} kW`} />
        <Big label="Rated capacity" value={`${r.capacityKw.toFixed(0)} kW`} sub="assumption" />
        <Big label="Utilisation" value={`${r.utilPct.toFixed(0)} %`} tone={r.utilPct > 100 ? 'crit' : r.utilPct > 90 ? 'warn' : undefined} />
      </div>

      <h4 className="panel-h mt-3 mb-1">Technology cooling system (secondary) · live</h4>
      <div className="grid grid-cols-3 gap-2">
        <Big label="Supply" value={`${fmt(r.tSupply)} °C`} sub={`setpoint ${s.params.tcsSupplySetC} · ${to(st.tSupply)}`} tone={!r.setpointHeld ? 'warn' : undefined} />
        <Big label="Return" value={`${fmt(r.tReturn)} °C`} sub={to(st.tReturn)} />
        <Big label="ΔT" value={`${fmt(r.deltaT)} K`} sub={to(st.deltaT)} />
        <Big label="Flow" value={`${r.flowLpm.toFixed(0)} L/min`} sub={`design ${r.designFlowLpm.toFixed(0)}`} tone={r.flowLpm === 0 ? 'crit' : undefined} />
        <Big label="Pump Δp" value={`${r.dpBar.toFixed(2)} bar`} />
        <Big label="Discharge" value={`${r.pressure.discharge.toFixed(2)} bar(g)`} sub={`suction ${r.pressure.suction.toFixed(1)}`} />
      </div>

      <h4 className="panel-h mt-3 mb-1">Pumps (N+1)</h4>
      <table className="w-full text-[11px]">
        <thead className="text-left text-slate-500">
          <tr>
            <th className="font-normal">Pump</th>
            <th className="font-normal">State</th>
            <th className="font-normal">Speed</th>
            <th className="font-normal">Flow</th>
            <th className="font-normal">Shaft kW</th>
          </tr>
        </thead>
        <tbody className="num">
          {r.pumps.map((p) => (
            <tr key={p.name}>
              <td className="text-slate-300">{p.name}</td>
              <td className={!p.available ? 'text-red-300' : p.running ? 'text-emerald-300' : 'text-amber-300'}>
                {!p.available ? 'failed' : p.running ? 'running' : 'standby'}
              </td>
              <td>{p.running ? `${p.rpm.toFixed(0)} rpm` : '—'}</td>
              <td>{p.running ? `${p.flowLpm.toFixed(0)} L/min` : '—'}</td>
              <td>{p.running ? p.powerKw.toFixed(2) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4 className="panel-h mt-3 mb-1">Heat exchanger & facility water (primary)</h4>
      <div className="grid grid-cols-3 gap-2">
        <Big label="FWS in → out" value={`${fmt(r.fws.tIn)} → ${fmt(r.fws.tOut)} °C`} />
        <Big label="FWS flow" value={`${r.fws.flowLpm.toFixed(0)} L/min`} />
        <Big label="Valve" value={`${r.fws.valvePct.toFixed(0)} %`} sub={to(st.fws.valvePct, 0)} tone={r.fws.valvePct > 99 ? 'warn' : undefined} />
        <Big label="Approach" value={`${fmt(r.hx.approachK)} K`} sub="TCS sup − FWS sup" />
        <Big label="Effectiveness ε" value={r.hx.effectiveness.toFixed(2)} sub={`NTU ${r.hx.ntu.toFixed(2)}`} />
        <Big label="UA" value={`${r.hx.uaKwK.toFixed(0)} kW/K`} sub="calibrated" />
      </div>

      <h4 className="panel-h mt-3 mb-1">Components {open ? '' : '· open the door to see them'}</h4>
      <div className="flex flex-wrap gap-1">
        {PARTS.map(([k, l]) => (
          <button key={k} className={`btn px-1.5 py-0.5 text-[11px] ${key === k ? 'btn-on' : ''}`} onClick={() => inspect(k, r.cduId, { kind: 'cdu', row: rowKey })}>
            {l}
          </button>
        ))}
      </div>
      <button className="btn mt-3 w-full" onClick={() => setTab('cooling')}>
        Change operating conditions → Cooling tab
      </button>
    </div>
  )
}
