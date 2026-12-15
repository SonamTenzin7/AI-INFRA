import { useState, type ReactNode } from 'react'
import { RACKS, RACK_BY_ID, ROW_ENDS } from '../data/layout'
import { DEFAULT_ALARM_CFG } from '../sim/alarms'
import { ASSUME, cduDesign, pumpCurve } from '../sim/cooling'
import { useSim } from '../sim/engine'
import { FAULTS, faultActive, FAULT_ASSUME, serverLabel, switchLabel, type CduFaultMode, type FaultDef, type FaultId } from '../sim/faults'
import { DYN, JOB, PLANT, groupLabel, groupOf, tankLevel } from '../sim/thermal'
import { useAppStore } from '../store/useAppStore'
import { useGoTo } from './Dashboard'
import { ST, UPS_LABEL } from './PowerPanel'
import { ClockBar } from './SimControls'

const ROWS = ['1A', '1B', '2A', '2B']
const cduOf = (row: string) => ROW_ENDS.cdus.find((c) => `${c.pod}${c.row}` === row)!.id
const f1 = (x: number) => x.toFixed(1)
const f0 = (x: number) => x.toFixed(0)
const omit = <T,>(o: Record<string, T>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k)) as Record<string, T>

type Tone = 'ok' | 'warn' | 'crit' | undefined
const toneCls = (t: Tone) => (t === 'crit' ? 'text-red-300' : t === 'warn' ? 'text-amber-300' : t === 'ok' ? 'text-emerald-300' : 'text-slate-200')

/** Stage 7: inject faults, watch the coupled models respond, read the engineering briefing, recover. */
export function FaultLab() {
  const faults = useAppStore((s) => s.faults)
  const cp = useAppStore((s) => s.cooling)
  const ep = useAppStore((s) => s.elec)
  const recoverAll = useSim((s) => s.recoverAll)
  const openDash = useAppStore((s) => s.openDash)
  const [open, setOpen] = useState<FaultId | null>('pump')
  const active = FAULTS.filter((f) => faultActive(f.id, faults, cp, ep))

  return (
    <div className="flex flex-col gap-3">
      <section className="flex flex-col gap-1.5 rounded border border-red-400/25 bg-red-500/5 p-2">
        <h3 className="panel-h text-red-200">Fault laboratory</h3>
        <p className="text-[11px] leading-snug text-slate-400">
          Inject a fault, watch the thermal, electrical and alarm models respond, diagnose it, then recover. Faults change physical parameters only; every value you see is computed.
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={active.length ? 'text-red-300' : 'text-emerald-300'}>{active.length ? `${active.length} fault${active.length > 1 ? 's' : ''} active` : 'No faults injected'}</span>
          <button className="btn ml-auto" title="Clear every fault, refill loops, reset breakers and GPUs" onClick={recoverAll}>
            Recover all
          </button>
          <button className="btn" onClick={() => openDash('overview')}>
            Dashboard
          </button>
        </div>
      </section>
      <ClockBar title="Simulation clock" />
      <div className="flex flex-col gap-1.5">
        {FAULTS.map((f) => (
          <FaultCard key={f.id} def={f} active={active.includes(f)} open={open === f.id} onToggle={() => setOpen(open === f.id ? null : f.id)} />
        ))}
      </div>
      <section className="rounded border border-white/10 bg-black/20 p-2 text-[10px] leading-snug text-slate-500">
        <b className="text-slate-400">Educational models.</b> Fault severities and their constants are assumptions, not OEM failure data: rack-hose loss K = {FAULT_ASSUME.rackBlockC}·((1/(1−b))²−1), fouled HX keeps{' '}
        {FAULT_ASSUME.foulingUaFrac * 100} % of UA, plant {cp.chillers} × {cp.chillerKw / 1000} MW chillers (COP {PLANT.chillerCop}) + dry coolers UA {cp.dryUaKwK} kW/K, {PLANT.bufferM3} m³ buffer; stalled GPUs draw{' '}
        {JOB.stallPowerFrac * 100} % of TDP; job restart {JOB.restartS} s.
      </section>
    </div>
  )
}

function FaultCard({ def, active, open, onToggle }: { def: FaultDef; active: boolean; open: boolean; onToggle: () => void }) {
  return (
    <div className={`rounded border ${active ? 'border-red-400/40 bg-red-500/5' : 'border-white/10 bg-black/20'}`}>
      <button className="flex w-full items-center gap-2 px-2 py-1.5 text-left" onClick={onToggle} aria-expanded={open}>
        <span className="num w-4 shrink-0 text-slate-500">{def.n}</span>
        <span className="flex-1 text-slate-200">{def.title}</span>
        <span className="shrink-0 text-[10px] text-slate-500">{def.system}</span>
        {active && (
          <span className="shrink-0 rounded-sm px-1 text-[10px] font-semibold whitespace-nowrap" style={{ background: ST.crit + '33', color: '#991b1b' }}>
            ● ACTIVE
          </span>
        )}
        <span className="shrink-0 text-slate-500">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-white/10 p-2">
          <Controls id={def.id} />
          <p className="text-[10px] leading-snug text-slate-500">
            <b className="text-slate-400">Watch:</b> {def.watch}
          </p>
          <Briefing def={def} />
        </div>
      )}
    </div>
  )
}

function Briefing({ def }: { def: FaultDef }) {
  const sections: [string, ReactNode][] = [
    ['What happened', <p key="w">{def.what}</p>],
    ['Why it happens', <List key="y" items={def.why} />],
    ['Components affected', <List key="a" items={def.affected} />],
    ['How the system responds', <List key="r" items={def.response} />],
    ['How engineers diagnose it', <List key="d" items={def.diagnose} />],
    ['How engineers prevent it', <List key="p" items={def.prevent} />],
  ]
  return (
    <div className="flex flex-col gap-1">
      <h4 className="panel-h">Engineering briefing</h4>
      {sections.map(([t, body], i) => (
        <details key={t} open={i === 0} className="rounded border border-white/5 bg-white/[0.02] px-2 py-1 text-[11px] leading-snug text-slate-300">
          <summary className="cursor-pointer text-slate-200">{t}</summary>
          <div className="mt-1">{body}</div>
        </details>
      ))}
    </div>
  )
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-0.5 pl-4">
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  )
}

/* ───────── shared bits ───────── */

function Sel<T extends string>({ label, value, options, onChange, disabled }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-slate-400">{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)} className="min-w-0 flex-1 rounded border border-white/10 bg-slate-900 px-1 py-0.5 disabled:opacity-60">
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}

function Readouts({ rows }: { rows: [string, string, Tone?][] }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded bg-black/30 px-2 py-1.5 text-[11px]">
      {rows.map(([k, v, t]) => (
        <div key={k} className="contents">
          <span className="text-slate-500">{k}</span>
          <span className={`num text-right ${toneCls(t)}`}>{v}</span>
        </div>
      ))}
    </div>
  )
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-1.5">{children}</div>
}

const rowOpts: [string, string][] = ROWS.map((r) => [r, `Row ${r} (${cduOf(r)})`])
const rackOptions = (): [string, string][] => RACKS.map((k) => [k.id, `Rack ${k.label} · pod ${k.pod} (${k.kind === 'mixed' ? 'B200+B300' : k.kind.toUpperCase()})`])
const slotOpts = (rackId: string): [string, string][] =>
  (RACK_BY_ID.get(rackId)?.items ?? []).filter((i) => i.type === 'hgx-b200' || i.type === 'hgx-b300').map((i) => [i.id, `U${i.u} · ${i.type === 'hgx-b300' ? 'B300' : 'B200'}`])

function useFaults() {
  const faults = useAppStore((s) => s.faults)
  const setFaults = useAppStore((s) => s.setFaults)
  return [faults, setFaults] as const
}

function ServerPicker({ rack, setRack, item, setItem, disabled }: { rack: string; setRack: (v: string) => void; item: string; setItem: (v: string) => void; disabled?: boolean }) {
  return (
    <>
      <Sel
        label="Rack"
        value={rack}
        options={rackOptions()}
        disabled={disabled}
        onChange={(v) => {
          setRack(v)
          setItem(slotOpts(v)[0][0])
        }}
      />
      <Sel label="Server" value={item} options={slotOpts(rack)} disabled={disabled} onChange={setItem} />
    </>
  )
}

/* ───────── per-fault controls + live readouts ───────── */

function Controls({ id }: { id: FaultId }) {
  switch (id) {
    case 'pump':
      return <PumpFault />
    case 'leak':
      return <LeakFault />
    case 'block':
      return <BlockFault />
    case 'gpu-hot':
      return <GpuHotFault />
    case 'cdu':
      return <CduFault />
    case 'chiller':
      return <ChillerFault />
    case 'ups':
      return <UpsFault />
    case 'psu':
      return <PsuFault />
    case 'switch':
      return <SwitchFault />
    case 'rack-power':
      return <RackPowerFault />
  }
}

function PumpFault() {
  const [f, set] = useFaults()
  const [row, setRow] = useState('1A')
  const [which, setWhich] = useState<'A' | 'B' | 'both'>('A')
  const r = useSim((s) => s.snap.rows.find((x) => x.key === row)!)
  const goTo = useGoTo()
  const on = f.pumpTrip[row]
  const gpuMax = Math.max(...r.groups.map((g) => g.caseC))
  return (
    <>
      <Sel label="CDU" value={row} options={rowOpts} onChange={setRow} />
      <Sel label="Pump" value={which} options={[['A', 'Pump A (duty)'], ['B', 'Pump B (standby)'], ['both', 'Both pumps']]} onChange={setWhich} />
      <Actions>
        <button className="btn btn-danger" onClick={() => set({ pumpTrip: { ...f.pumpTrip, [row]: [which !== 'B', which !== 'A'] } })}>
          Trip pump{which === 'both' ? 's' : ''}
        </button>
        <button className="btn" disabled={!on} onClick={() => set({ pumpTrip: omit(f.pumpTrip, row) })}>
          Repair (clear)
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'cdu', id: cduOf(row) })}>
          Go to CDU
        </button>
      </Actions>
      <Readouts
        rows={[
          ['Pumps', r.pumps.map((p, i) => `${i ? 'B' : 'A'} ${p.running ? 'RUN' : p.available ? 'standby' : 'FAILED'}`).join(' · '), r.pumps.some((p) => !p.available) ? (r.pumps.some((p) => p.running) ? 'warn' : 'crit') : 'ok'],
          ['Failover', r.failoverTimer !== null ? `standby starts in ${f1(r.failoverTimer)} s` : '—'],
          ['Row flow', `${f0(r.flowLpm)} L/min`, r.flowLpm < 1 ? 'crit' : undefined],
          ['TCS supply → return', `${f1(r.tS)} → ${f1(r.tR)} °C`],
          ['Hottest GPU in row', `${f1(gpuMax)} °C`, gpuMax >= DEFAULT_ALARM_CFG.gpuCritC ? 'crit' : gpuMax >= DEFAULT_ALARM_CFG.gpuWarnC ? 'warn' : undefined],
        ]}
      />
    </>
  )
}

function LeakFault() {
  const cp = useAppStore((s) => s.cooling)
  const setCooling = useAppStore((s) => s.setCooling)
  const repair = useSim((s) => s.repairLeak)
  const goTo = useGoTo()
  const [rack, setRack] = useState('P1-A03')
  const [rate, setRate] = useState('2')
  const leaking = cp.leakRackId !== null
  const target = leaking ? cp.leakRackId! : rack
  const k = RACK_BY_ID.get(target)!
  const r = useSim((s) => s.snap.rows.find((x) => x.key === `${k.pod}${k.row}`)!)
  const lvl = tankLevel(r)
  return (
    <>
      <Sel label="Rack" value={target} options={rackOptions()} onChange={setRack} disabled={leaking} />
      <Sel label="Leak rate" value={leaking ? String(cp.leakLpm) : rate} options={[['0.5', '0.5 L/min (weeping QD)'], ['2', '2 L/min (failed seal)'], ['5', '5 L/min (split hose)'], ['20', '20 L/min (hose off)']]} onChange={setRate} disabled={leaking} />
      <Actions>
        <button className="btn btn-danger" disabled={leaking} onClick={() => setCooling({ leakRackId: rack, leakLpm: Number(rate) })}>
          Start leak
        </button>
        <button className="btn" disabled={!leaking} onClick={() => setCooling({ leakRackId: null })}>
          Isolate leak
        </button>
        <button className="btn" disabled={leaking || (r.leakedL === 0 && !r.lowLevelTrip)} title="Repair the joint, mop up, top the loop up and reset the leak alarms" onClick={repair}>
          Repair & top up
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'rack', id: target })}>
          Go to rack
        </button>
      </Actions>
      <Readouts
        rows={[
          ['Coolant lost', `${f1(r.leakedL)} L`, r.leakedL > 0 ? 'warn' : undefined],
          ['Leak rope', r.leakDetected ? 'WET: alarm' : `dry (alarms at ${DYN.leakDetectL} L)`, r.leakDetected ? 'crit' : 'ok'],
          ['CDU tank level', `${f0(lvl * 100)} % (low ${DYN.tankLowLevel * 100} %, trip ${DYN.tankTripLevel * 100} %)`, r.lowLevelTrip ? 'crit' : lvl < DYN.tankLowLevel ? 'warn' : undefined],
          ['Pumps', r.lowLevelTrip ? 'STOPPED (low-low level)' : r.pumps.some((p) => p.running) ? 'running' : 'stopped', r.lowLevelTrip ? 'crit' : undefined],
          ['Row flow', `${f0(r.flowLpm)} L/min`],
        ]}
      />
    </>
  )
}

function BlockFault() {
  const [f, set] = useFaults()
  const cp = useAppStore((s) => s.cooling)
  const goTo = useGoTo()
  const [where, setWhere] = useState<'cdu' | 'rack'>('rack')
  const [row, setRow] = useState('1A')
  const [rack, setRack] = useState('P1-A04')
  const [pct, setPct] = useState('0.9')
  const rk = RACK_BY_ID.get(rack)!
  const rowKey = where === 'cdu' ? row : `${rk.pod}${rk.row}`
  const r = useSim((s) => s.snap.rows.find((x) => x.key === rowKey)!)
  const { k } = pumpCurve(cduDesign(cp).designLpm)
  const dpStrainer = k * (r.kMult - 1) * r.flowLpm ** 2
  const gs = r.groups.filter((g) => g.rackId === rack)
  const others = r.groups.filter((g) => g.rackId !== rack)
  const hot = gs.length ? Math.max(...gs.map((g) => g.caseC)) : 0
  const peer = others.length ? others.reduce((a, g) => a + g.caseC, 0) / others.length : 0
  const on = where === 'cdu' ? (f.blockCdu[row] ?? 0) > 0 : (f.blockRack[rack] ?? 0) > 0
  return (
    <>
      <Sel label="Location" value={where} options={[['rack', 'Rack supply hose / valve'], ['cdu', 'CDU strainer (whole row)']]} onChange={setWhere} />
      {where === 'cdu' ? <Sel label="CDU" value={row} options={rowOpts} onChange={setRow} /> : <Sel label="Rack" value={rack} options={rackOptions()} onChange={setRack} />}
      <Sel label="Area blocked" value={pct} options={(where === 'cdu' ? ['0.5', '0.7', '0.85'] : ['0.5', '0.8', '0.9', '1']).map((x) => [x, `${Number(x) * 100} %${x === '1' ? ' (valve shut)' : ''}`])} onChange={setPct} />
      <Actions>
        <button className="btn btn-danger" onClick={() => (where === 'cdu' ? set({ blockCdu: { ...f.blockCdu, [row]: Number(pct) } }) : set({ blockRack: { ...f.blockRack, [rack]: Number(pct) } }))}>
          Block
        </button>
        <button className="btn" disabled={!on} onClick={() => (where === 'cdu' ? set({ blockCdu: omit(f.blockCdu, row) }) : set({ blockRack: omit(f.blockRack, rack) }))}>
          {where === 'cdu' ? 'Clean strainer' : 'Open valve / clear'}
        </button>
        <button className="btn" onClick={() => goTo(where === 'cdu' ? { kind: 'cdu', id: cduOf(row) } : { kind: 'rack', id: rack })}>
          Go to
        </button>
      </Actions>
      <Readouts
        rows={[
          ['Row flow', `${f0(r.flowLpm)} L/min`],
          ['Pump head', `${f1(k * r.kMult * r.flowLpm ** 2)} bar`, r.kMult > 1.05 ? 'warn' : undefined],
          ['Strainer Δp', `${dpStrainer.toFixed(2)} bar`, dpStrainer > 1 ? 'crit' : dpStrainer > 0.3 ? 'warn' : undefined],
          ...(where === 'rack'
            ? ([
                [`Rack ${rk.label} GPUs`, `${f1(hot)} °C`, hot >= DEFAULT_ALARM_CFG.gpuCritC ? 'crit' : hot >= DEFAULT_ALARM_CFG.gpuWarnC ? 'warn' : undefined],
                ['Other racks (avg)', `${f1(peer)} °C`],
                ['Rack plate flow', `${gs.length ? gs[0].plateLpm.toFixed(2) : '—'} L/min per GPU`],
              ] as [string, string, Tone?][])
            : []),
        ]}
      />
    </>
  )
}

function GpuHotFault() {
  const [f, set] = useFaults()
  const goTo = useGoTo()
  const resetGpus = useSim((s) => s.resetGpus)
  const [rack, setRack] = useState('P1-A03')
  const [item, setItem] = useState('P1-A03-S2')
  const [mult, setMult] = useState('3')
  const k = RACK_BY_ID.get(rack)!
  const r = useSim((s) => s.snap.rows.find((x) => x.key === `${k.pod}${k.row}`)!)
  const g = groupOf(r, item)
  const peers = r.groups.filter((x) => x.rackId === rack && x !== g)
  const peer = peers.length ? peers.reduce((a, x) => a + x.caseC, 0) / peers.length : NaN
  const on = (f.gpuHot[item] ?? 1) > 1
  return (
    <>
      <ServerPicker rack={rack} setRack={setRack} item={item} setItem={setItem} />
      <Sel label="Cause" value={mult} options={[['2', 'Aged TIM (R × 2)'], ['3', 'TIM pump-out (R × 3)'], ['20', 'Air-locked cold plate (R × 20)']]} onChange={setMult} />
      <Actions>
        <button className="btn btn-danger" onClick={() => set({ gpuHot: { ...f.gpuHot, [item]: Number(mult) } })}>
          Degrade cold plate
        </button>
        <button className="btn" disabled={!on} onClick={() => set({ gpuHot: omit(f.gpuHot, item) })}>
          Re-seat plate (clear)
        </button>
        <button className="btn" disabled={!g?.shutdown} onClick={resetGpus}>
          Reset GPUs
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'rack', id: rack })}>
          Go to rack
        </button>
      </Actions>
      <Readouts
        rows={[
          [`Server ${serverLabel(item)}`, g ? `${f1(g.caseC)} °C` : '—', g?.shutdown ? 'crit' : g && g.throttle < 0.98 ? 'warn' : undefined],
          ['Rack neighbours (avg)', Number.isFinite(peer) ? `${f1(peer)} °C` : '—'],
          ['Clocks', g?.shutdown ? 'SHUTDOWN (latched)' : g && g.throttle < 0.98 ? `throttled to ${f0(g.throttle * 100)} %` : 'full', g?.shutdown ? 'crit' : g && g.throttle < 0.98 ? 'warn' : 'ok'],
          ['GPU power', g ? `${f0(g.powerW)} W` : '—'],
          ['Plate R multiplier', `× ${g?.rthMult ?? 1}`],
        ]}
      />
    </>
  )
}

function CduFault() {
  const [f, set] = useFaults()
  const cp = useAppStore((s) => s.cooling)
  const goTo = useGoTo()
  const [row, setRow] = useState('1B')
  const [mode, setMode] = useState<CduFaultMode>('valve')
  const r = useSim((s) => s.snap.rows.find((x) => x.key === row)!)
  const on = !!f.cdu[row]
  const sp = r.tS - cp.tcsSupplySetC
  return (
    <>
      <Sel label="CDU" value={row} options={rowOpts} onChange={setRow} />
      <Sel
        label="Mode"
        value={mode}
        options={[
          ['valve', 'FWS control valve stuck closed'],
          ['fouling', `Heat-exchanger fouling (UA ${FAULT_ASSUME.foulingUaFrac * 100} %)`],
          ['trip', 'Controller fault: unit stops'],
        ]}
        onChange={setMode}
      />
      <Actions>
        <button className="btn btn-danger" onClick={() => set({ cdu: { ...f.cdu, [row]: mode } })}>
          Fail CDU
        </button>
        <button className="btn" disabled={!on} onClick={() => set({ cdu: omit(f.cdu, row) })}>
          Repair (clear)
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'cdu', id: cduOf(row) })}>
          Go to CDU
        </button>
      </Actions>
      <Readouts
        rows={[
          ['Fault', r.cduFault ? { valve: 'valve stuck closed', fouling: 'HX fouled', trip: 'unit stopped' }[r.cduFault] : 'none', r.cduFault ? 'crit' : 'ok'],
          ['Valve cmd / actual', `${f0(r.valveCmd * 100)} % / ${f0(r.valve * 100)} %`, r.valveCmd - r.valve > 0.2 ? 'crit' : r.valve > 0.97 ? 'warn' : undefined],
          ['HX duty / IT heat', `${f0(r.qHxKw)} / ${f0(r.qLiquidKw)} kW`, r.qHxKw < r.qLiquidKw * 0.9 ? 'warn' : undefined],
          ['Approach (TCS − FWS)', `${f1(r.tS - r.fwsInC)} K (design ${ASSUME.ratedApproachK} K)`],
          ['TCS supply', `${f1(r.tS)} °C (set ${cp.tcsSupplySetC})`, sp > 2 ? 'warn' : undefined],
          ['Hottest GPU', `${f1(Math.max(...r.groups.map((g) => g.caseC)))} °C`],
        ]}
      />
    </>
  )
}

function ChillerFault() {
  const [f, set] = useFaults()
  const cp = useAppStore((s) => s.cooling)
  const setCooling = useAppStore((s) => s.setCooling)
  const goTo = useGoTo()
  const pl = useSim((s) => s.snap.plant)
  const tS = useSim((s) => Math.max(...s.snap.rows.map((r) => r.tS)))
  const over = pl.tSup - cp.fwsSupplyC
  return (
    <>
      <label className="flex items-center gap-2">
        <span className="w-20 shrink-0 text-slate-400">Outdoor</span>
        <input type="range" min={0} max={45} step={1} value={cp.ambientC} onChange={(e) => setCooling({ ambientC: Number(e.target.value) })} className="flex-1 accent-cyan-400" />
        <span className="num w-12 text-right">{cp.ambientC} °C</span>
      </label>
      <Actions>
        <button className="btn" onClick={() => setCooling({ ambientC: 35 })}>
          Hot day (35 °C)
        </button>
        <button className="btn btn-danger" disabled={f.chillersFailed >= 1 || cp.chillers < 1} onClick={() => set({ chillersFailed: 1 })}>
          Fail 1 chiller
        </button>
        {cp.chillers > 1 && (
          <button className="btn btn-danger" disabled={f.chillersFailed >= cp.chillers} onClick={() => set({ chillersFailed: cp.chillers })}>
            Fail {cp.chillers === 2 ? 'both' : `all ${cp.chillers}`}
          </button>
        )}
        <button className="btn" disabled={!f.chillersFailed} onClick={() => set({ chillersFailed: 0 })}>
          Restore
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'plant' })}>
          Go to plant
        </button>
      </Actions>
      <Readouts
        rows={[
          ['Chillers available', `${pl.chAvail} of ${pl.chTotal}`, pl.chAvail < pl.chTotal ? 'warn' : 'ok'],
          ['Heat in (all CDUs)', `${f0(pl.qInKw)} kW`],
          ['Dry coolers', `${f0(pl.qFreeKw)} kW (max ${f0(pl.qFreeMaxKw)})`],
          ['Chillers', `${f0(pl.qChKw)} kW (${f0(pl.qChKw / PLANT.chillerCop)} kWe)`],
          ['FWS supply', `${f1(pl.tSup)} °C (set ${cp.fwsSupplyC})`, over > 5 ? 'crit' : over > 1.5 ? 'warn' : undefined],
          ['FWS return', `${f1(pl.tRet)} °C`],
          ['Warmest TCS supply', `${f1(tS)} °C (set ${cp.tcsSupplySetC})`, tS > cp.tcsSupplySetC + 2 ? 'warn' : undefined],
        ]}
      />
    </>
  )
}

function UpsFault() {
  const ep = useAppStore((s) => s.elec)
  const setElec = useAppStore((s) => s.setElec)
  const goTo = useGoTo()
  const [side, setSide] = useState<'A' | 'B'>('A')
  const [mode, setMode] = useState<'bypass' | 'off'>('off')
  const pw = useSim((s) => s.snap.power)
  const i = side === 'A' ? 0 : 1
  const o = 1 - i
  const sd = pw.sides[i]
  const other = pw.sides[o]
  const capped = useSim((s) => s.snap.rows.some((r) => r.groups.some((g) => g.capped)))
  const on = ep.upsFault[i] || ep.upsOutputFail[i]
  const busO = pw.buses.filter((b) => b.side === other.side)
  const flip = (a: [boolean, boolean], v: boolean): [boolean, boolean] => (i === 0 ? [v, a[1]] : [a[0], v])
  return (
    <>
      <Sel label="UPS" value={side} options={[['A', 'UPS-A (side A)'], ['B', 'UPS-B (side B)']]} onChange={setSide} />
      <Sel label="Mode" value={mode} options={[['off', 'Output lost (inverter + bypass)'], ['bypass', 'Internal fault → static bypass']]} onChange={setMode} />
      <Actions>
        <button className="btn btn-danger" onClick={() => setElec(mode === 'off' ? { upsOutputFail: flip(ep.upsOutputFail, true) } : { upsFault: flip(ep.upsFault, true) })}>
          Fail UPS-{side}
        </button>
        <button className="btn" disabled={!on} onClick={() => setElec({ upsFault: flip(ep.upsFault, false), upsOutputFail: flip(ep.upsOutputFail, false) })}>
          Repair (clear)
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'power', equip: 'ups', side })}>
          Go to UPS
        </button>
      </Actions>
      <Readouts
        rows={[
          [`UPS-${side}`, UPS_LABEL[sd.ups], sd.ups === 'off' ? 'crit' : sd.ups === 'bypass' ? 'warn' : 'ok'],
          [`UPS-${other.side} load`, `${f0(other.upsOutKw)} kW (${f0(other.upsLoadFrac * 100)} %)`, other.upsLoadFrac > 1 ? 'crit' : other.upsLoadFrac > 0.8 ? 'warn' : undefined],
          [`Side ${other.side} busways`, busO.map((b) => `${b.row} ${f0(b.amps)} A`).join(' · ')],
          ['Rows on one feed', `${Object.values(pw.supply).filter((s) => s.feeds === 1).length} of 4`, Object.values(pw.supply).some((s) => s.feeds < 2) ? 'warn' : 'ok'],
          ['B300 GPU power caps', capped ? 'ENGAGED' : 'none', capped ? 'warn' : undefined],
        ]}
      />
    </>
  )
}

function PsuFault() {
  const [f, set] = useFaults()
  const goTo = useGoTo()
  const resetGpus = useSim((s) => s.resetGpus)
  const [rack, setRack] = useState('P2-A02')
  const [item, setItem] = useState('P2-A02-S1')
  const [n, setN] = useState('2')
  const k = RACK_BY_ID.get(rack)!
  const r = useSim((s) => s.snap.rows.find((x) => x.key === `${k.pod}${k.row}`)!)
  const sup = useSim((s) => s.snap.power.supply[`${k.pod}${k.row}`])
  const gi = r.groups.findIndex((g) => g.items.includes(item))
  const g = r.groups[gi]
  const online = g && g.psuFailed > 0 ? (sup?.psuOnline[gi] ?? 0) : sup ? sup.feeds * 2 : 4
  const on = (f.psuFailed[item] ?? 0) > 0
  const cap = g && sup ? sup.capW[gi] : Infinity
  return (
    <>
      <ServerPicker rack={rack} setRack={setRack} item={item} setItem={setItem} />
      <Sel label="Failed PSUs" value={n} options={[['1', '1 (PSU1, feed A)'], ['2', '2 (both on feed A)'], ['3', '3 (only PSU4 left)'], ['4', 'All 4']]} onChange={setN} />
      <Actions>
        <button className="btn btn-danger" onClick={() => set({ psuFailed: { ...f.psuFailed, [item]: Number(n) } })}>
          Fail PSUs
        </button>
        <button className="btn" disabled={!on} onClick={() => set({ psuFailed: omit(f.psuFailed, item) })}>
          Hot-swap (clear)
        </button>
        <button className="btn" disabled={!g?.shutdown || g.unpowered} onClick={resetGpus}>
          Power on / reset
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'rack', id: rack })}>
          Go to rack
        </button>
      </Actions>
      <Readouts
        rows={[
          ['PSUs on line', `${online} of 4`, online === 0 ? 'crit' : online < 2 ? 'crit' : online < 4 ? 'warn' : 'ok'],
          ['Server state', g?.unpowered ? 'OFF (no PSU)' : g?.shutdown ? 'off: needs reset' : 'running', g?.unpowered || g?.shutdown ? 'crit' : 'ok'],
          ['GPU power limit', Number.isFinite(cap) ? `${f0(cap)} W per GPU` : 'none', Number.isFinite(cap) ? 'warn' : undefined],
          ['GPU power', g ? `${f0(g.powerW)} W${g.capped ? ' (CAPPED)' : ''}` : '—', g?.capped ? 'warn' : undefined],
        ]}
      />
    </>
  )
}

function SwitchFault() {
  const [f, set] = useFaults()
  const goTo = useGoTo()
  const [kind, setKind] = useState<'leaf' | 'tor'>('leaf')
  const [row, setRow] = useState('1A')
  const [rack, setRack] = useState('P1-A01')
  const id = kind === 'leaf' ? `leaf:${row}` : `${rack}-TOR`
  const jobs = useSim((s) => s.snap.jobs)
  const it = useSim((s) => s.snap.power.totals.itKw)
  const util = useSim((s) => {
    let n = 0
    let u = 0
    for (const r of s.snap.rows)
      for (const g of r.groups) {
        n += g.gpus
        if (!g.shutdown && !g.unpowered && !g.stalled) u += g.gpus * (g.powerW / g.nominalW)
      }
    return n ? (u / n) * 100 : 0
  })
  const on = f.switchDown.includes(id)
  return (
    <>
      <Sel label="Switch" value={kind} options={[['leaf', 'Compute-fabric leaf (row network rack)'], ['tor', 'Frontend ToR switch (in rack)']]} onChange={setKind} />
      {kind === 'leaf' ? <Sel label="Row" value={row} options={ROWS.map((r) => [r, `NET-P${r} (row ${r})`])} onChange={setRow} /> : <Sel label="Rack" value={rack} options={rackOptions()} onChange={setRack} />}
      <Actions>
        <button className="btn btn-danger" disabled={on} onClick={() => set({ switchDown: [...f.switchDown, id] })}>
          Fail switch
        </button>
        <button className="btn" disabled={!on} onClick={() => set({ switchDown: f.switchDown.filter((x) => x !== id) })}>
          Replace (clear)
        </button>
        <button className="btn" onClick={() => goTo(kind === 'leaf' ? { kind: 'cdu', id: cduOf(row) } : { kind: 'rack', id: rack })}>
          Go to
        </button>
      </Actions>
      <Readouts
        rows={[
          ['Switches down', f.switchDown.length ? f.switchDown.map(switchLabel).join('; ') : 'none', f.switchDown.length ? 'crit' : 'ok'],
          ...jobs.map(
            (j) =>
              [`Pod ${j.pod} job`, j.state === 'running' ? 'running' : j.state === 'stalled' ? 'STALLED' : `restarting (${f0(j.timer)} s)`, j.state === 'running' ? 'ok' : j.state === 'stalled' ? 'crit' : 'warn'] as [string, string, Tone],
          ),
          ['GPU utilisation', `${f0(util)} %`, util < 50 ? 'crit' : undefined],
          ['IT power', `${f1(it / 1000)} MW`],
        ]}
      />
    </>
  )
}

function RackPowerFault() {
  const [f, set] = useFaults()
  const cp = useAppStore((s) => s.cooling)
  const cfg = useAppStore((s) => s.alarmCfg)
  const goTo = useGoTo()
  const [rack, setRack] = useState('P2-A01')
  const [n, setN] = useState('2')
  const k = RACK_BY_ID.get(rack)!
  const rp = useSim((s) => s.snap.power.racks[rack])
  const r = useSim((s) => s.snap.rows.find((x) => x.key === `${k.pod}${k.row}`)!)
  const kw = rp ? rp.kw[0] + rp.kw[1] : 0
  const on = (f.extraServers[rack] ?? 0) > 0
  const main = r.groups.find((g) => g.rackId === rack && g.main)
  return (
    <>
      <Sel label="Rack" value={rack} options={rackOptions()} onChange={setRack} />
      <Sel label="Added" value={n} options={[['1', '1 extra server (U35–U38)'], ['2', '2 extra servers (U35–U42)']]} onChange={setN} />
      <Actions>
        <button className="btn btn-danger" onClick={() => set({ extraServers: { ...f.extraServers, [rack]: Number(n) } })}>
          Install servers
        </button>
        <button className="btn" disabled={!on} onClick={() => set({ extraServers: omit(f.extraServers, rack) })}>
          Remove (clear)
        </button>
        <button className="btn" onClick={() => goTo({ kind: 'rack', id: rack })}>
          Go to rack
        </button>
      </Actions>
      <Readouts
        rows={[
          ['Servers in rack', `${(RACK_BY_ID.get(rack)?.items.filter((i) => i.type.startsWith('hgx')).length ?? 0) + (main?.extra ?? 0)}${main?.extra ? ` (${main.extra} unplanned)` : ''}`, main?.extra ? 'warn' : undefined],
          ['Rack power', `${f1(kw)} kW of ${cfg.rackCapKw} kW (${f0((kw / cfg.rackCapKw) * 100)} %)`, kw >= cfg.rackCapKw ? 'crit' : kw >= (cfg.rackCapKw * cfg.rackWarnPct) / 100 ? 'warn' : 'ok'],
          ['Rack PDU current', rp ? `A ${f0(rp.amps[0])} A · B ${f0(rp.amps[1])} A` : '—'],
          [`${cduOf(r.key)} load`, `${f0(r.qLiquidKw)} kW (${f0((r.qLiquidKw / cp.cduCapacityKw) * 100)} %)`, r.qLiquidKw > cp.cduCapacityKw ? 'crit' : r.qLiquidKw > cp.cduCapacityKw * 0.9 ? 'warn' : undefined],
          ['Row GPU max', `${f1(Math.max(...r.groups.map((g) => g.caseC)))} °C`],
        ]}
      />
      {main && <p className="text-[10px] text-slate-500">Flow is balanced by heat, so the {groupLabel(main)} servers share the row’s flow with the newcomers.</p>}
    </>
  )
}

