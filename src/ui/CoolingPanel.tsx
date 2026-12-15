import { FLUIDS, type Fluid } from '../sim/coolant'
import { ASSUME } from '../sim/cooling'
import { fmt } from '../sim/probe'
import { useCooling } from '../sim/useCooling'
import { TEMP_GRADIENT_CSS } from '../scene/flow'
import { useAppStore } from '../store/useAppStore'
import { SimControls } from './SimControls'

export function CoolingPanel() {
  const s = useCooling()
  const p = s.params
  const set = useAppStore((st) => st.setCooling)
  const reset = useAppStore((st) => st.resetCooling)
  const selectCdu = useAppStore((st) => st.selectCdu)

  return (
    <div className="flex flex-col gap-4">
      <SimControls />
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="panel-h">Operating conditions</h3>
          <button className="btn px-1.5 py-0.5 text-[10px]" onClick={reset}>
            Reset
          </button>
        </div>
        <Slider label="IT load" unit="%" min={0} max={120} step={5} value={p.itLoadPct} onChange={(v) => set({ itLoadPct: v })} />
        <Slider label="TCS supply setpoint" unit="°C" min={18} max={45} step={0.5} value={p.tcsSupplySetC} onChange={(v) => set({ tcsSupplySetC: v })} />
        <Slider label="Facility water supply" unit="°C" min={12} max={40} step={0.5} value={p.fwsSupplyC} onChange={(v) => set({ fwsSupplyC: v })} />
        <Slider label="Pump speed" unit="%" min={20} max={100} step={1} value={p.pumpSpeedPct} onChange={(v) => set({ pumpSpeedPct: v })} />
        <Slider label="CDU rated capacity" unit="kW" min={400} max={2000} step={50} value={p.cduCapacityKw} onChange={(v) => set({ cduCapacityKw: v })} />
        <label className="flex items-center gap-2">
          <span className="w-28 text-slate-400">Coolant</span>
          <select
            value={p.fluidId}
            onChange={(e) => set({ fluidId: e.target.value as Fluid['id'] })}
            className="flex-1 rounded border border-white/10 bg-slate-900 px-1 py-0.5"
          >
            {Object.values(FLUIDS).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-1.5">
          {(['A', 'B'] as const).map((n, i) => (
            <button
              key={n}
              className={`btn ${p.pumpAvail[i] ? '' : 'border-red-400/50 bg-red-500/15 text-red-200'}`}
              onClick={() => {
                const a: [boolean, boolean] = [...p.pumpAvail]
                a[i] = !a[i]
                set({ pumpAvail: a })
              }}
            >
              Pump {n}: {p.pumpAvail[i] ? 'available' : 'FAILED'}
            </button>
          ))}
          <button className={`btn ${p.runBoth ? 'btn-on' : ''}`} onClick={() => set({ runBoth: !p.runBoth })}>
            Run both pumps
          </button>
        </div>
        <Slider label="GPU throttle at" unit="°C" min={60} max={100} step={1} value={p.gpuThrottleC} onChange={(v) => set({ gpuThrottleC: Math.min(v, p.gpuShutdownC - 1) })} />
        <Slider label="GPU shutdown at" unit="°C" min={65} max={110} step={1} value={p.gpuShutdownC} onChange={(v) => set({ gpuShutdownC: Math.max(v, p.gpuThrottleC + 1) })} />
        <p className="text-[10px] text-slate-500">
          The GPU throttle and shutdown temperatures are educational assumptions: NVIDIA's actual slowdown and shutdown limits are not modelled. Changes take effect over time; watch
          the chart above.
        </p>
        <p className="text-[10px] text-slate-500">Applies to all four CDUs. Pump A is duty and pump B is standby; B starts automatically if A fails.</p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="panel-h">Loops · live</h3>
        <table className="w-full text-[11px]">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="font-normal">Row</th>
              <th className="font-normal">kW</th>
              <th className="font-normal">L/min</th>
              <th className="font-normal">Sup→Ret °C</th>
              <th className="font-normal">CDU</th>
            </tr>
          </thead>
          <tbody className="num">
            {s.rows.map((r) => (
              <tr key={r.key} className="cursor-pointer hover:bg-white/5" onClick={() => selectCdu(r.cduId)}>
                <td className="text-slate-300">{r.key}</td>
                <td>{r.loadKw.toFixed(0)}</td>
                <td className={r.flowLpm === 0 ? 'text-red-300' : ''}>{r.flowLpm.toFixed(0)}</td>
                <td className={!r.setpointHeld ? 'text-amber-300' : ''}>
                  {fmt(r.tSupply)}→{fmt(r.tReturn)}
                </td>
                <td className={r.status === 'no-flow' ? 'text-red-300' : r.status !== 'ok' ? 'text-amber-300' : 'text-emerald-300'}>
                  {r.utilPct.toFixed(0)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          <span className="text-slate-500">Heat to liquid</span>
          <span className="num text-right">{s.totals.liquidKw.toFixed(0)} kW</span>
          <span className="text-slate-500">Heat to air</span>
          <span className="num text-right">{s.totals.airKw.toFixed(0)} kW</span>
          <span className="text-slate-500">CDU pump power</span>
          <span className="num text-right">{s.totals.pumpKw.toFixed(1)} kW</span>
          <span className="text-slate-500">FWS flow / return</span>
          <span className="num text-right">
            {s.totals.fwsFlowLpm.toFixed(0)} L/min · {fmt(s.totals.fwsReturnC)} °C
          </span>
        </div>
        <p className="text-[10px] text-slate-500">Click a row to open its CDU.</p>
      </section>

      <section className="flex flex-col gap-1.5">
        <h3 className="panel-h">Pipe colour = coolant temperature</h3>
        <div className="h-2.5 rounded-sm" style={{ background: TEMP_GRADIENT_CSS }} />
        <div className="flex justify-between text-[10px] text-slate-500">
          <span>20 °C</span>
          <span>35 °C</span>
          <span>50 °C+</span>
        </div>
        <p className="text-[10px] text-slate-500">
          Chevrons point downstream and move at a speed proportional to the computed velocity (V̇/A). Stopped chevrons mean no flow.
        </p>
      </section>

      <section className="rounded border border-white/10 bg-black/20 p-2 text-[10px] leading-snug text-slate-500">
        <b className="text-slate-400">Model scope:</b> steady state only. Simplifications: balanced flow, no elevation head, constant fluid properties. Assumptions: UA calibrated
        to a {ASSUME.ratedApproachK} K approach at rated duty, pump curve shutoff {ASSUME.shutoffHeadBar} bar, system Δp {ASSUME.designDpBar} bar at design flow. Also assumed: 400 L loop inventory, 600 J/K per GPU,
        5 s pump failover. Use OEM CDU and cold-plate data for design.
      </section>
    </div>
  )
}

function Slider(props: { label: string; unit: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-28 text-slate-400">{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(+e.target.value)}
        className="min-w-0 flex-1 accent-cyan-400"
      />
      <span className="num w-16 text-right">
        {props.value} {props.unit}
      </span>
    </label>
  )
}
