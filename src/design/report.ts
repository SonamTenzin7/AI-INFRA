/**
 * Engineering report for the design project (spec §11): final configuration, assumptions,
 * calculations, thermal budget, power budget, simulation results and identified risks.
 * Produced as a self-contained HTML document (print to PDF from the browser).
 */
import { NETWORK_ITEMS, STATUS_LABEL, SYSTEMS } from '../data/hardware'
import { ROW_KEYS_ALL } from '../data/layout'
import { DEFAULT_ALARM_CFG } from '../sim/alarms'
import { FLUIDS } from '../sim/coolant'
import { ASSUME } from '../sim/cooling'
import { PWR } from '../sim/power'
import { RACK_MANIFOLD_LPM } from '../sim/rack'
import { JOB, PLANT } from '../sim/thermal'
import { BRIEF, templateOf, type FacilityDesign } from './design'
import type { Evaluation } from './evaluate'
import type { ScenarioResult } from './suite'

export interface Risk {
  severity: 'high' | 'medium' | 'low'
  title: string
  detail: string
  mitigation: string
}

/** Stable fingerprint of a design, used to tell whether simulation results are current. */
export function designStamp(d: FacilityDesign) {
  const s = JSON.stringify({ templates: d.templates, rows: d.rows, cooling: d.cooling, elec: d.elec })
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(16)
}

export function risks(ev: Evaluation, results: ScenarioResult[] | null): Risk[] {
  const out: Risk[] = []
  for (const c of ev.checks)
    if (c.status !== 'pass')
      out.push({
        severity: c.status === 'fail' ? 'high' : 'medium',
        title: `${c.label}: ${c.value}`,
        detail: `${c.why} Limit: ${c.limit}.`,
        mitigation: c.status === 'fail' ? 'Must be resolved before the design can be accepted.' : 'Accept with justification, or add margin.',
      })
  for (const r of results ?? []) {
    if (r.pass === false)
      out.push({
        severity: 'high',
        title: `Simulation failed: ${r.title}`,
        detail: r.criteria.filter((c) => !c.ok).map((c) => c.label).join('; ') + '.',
        mitigation: 'Revise the design and re-run the simulation suite.',
      })
    if (r.id === 'ups-loss' && r.notes.length)
      out.push({
        severity: 'medium',
        title: 'Performance loss on a single electrical side',
        detail: r.notes[0],
        mitigation: 'Use servers whose PSUs on one feed can carry full GPU power (N+N PSUs), or accept reduced throughput during single-side operation.',
      })
    if (r.id === 'cdu-loss')
      out.push({
        severity: 'high',
        title: 'Single CDU per row (no CDU-level redundancy)',
        detail: `${r.metrics.map((m) => m.join(': ')).join('; ')}. ${r.notes[0] ?? ''}`,
        mitigation: 'Provide N+1 CDUs on a shared secondary header or cross-tied rows; hold critical spares; define a fast-repair procedure.',
      })
  }
  const rackMax = Math.max(...ev.templates.filter((x) => x.racks > 0).map((x) => x.b.powerKw))
  out.push(
    {
      severity: 'medium',
      title: 'Coolant leakage inside IT racks',
      detail: 'Every server has quick-disconnects and cold-plate connections inside the rack. A leak drains the loop and can damage equipment.',
      mitigation: 'Leak-detection rope under every rack and CDU, drip trays, negative-pressure or low-pressure secondary loops where offered, and tested QD maintenance procedures.',
    },
    {
      severity: 'medium',
      title: 'Synchronised workload power swings',
      detail: 'One synchronous job per pod: a failure stalls the pod and its GPUs drop to idle power together, then step back up on restart.',
      mitigation: 'Check UPS, generator and CDU control response to load steps of a whole pod; consider power smoothing or staged restarts.',
    },
    {
      severity: 'low',
      title: 'Common-mode failures',
      detail: 'Both electrical sides share one building, one facility-water plant and one control system.',
      mitigation: 'Fire compartmentation between sides, plant controls with manual fallback, and site-level disaster recovery.',
    },
    {
      severity: rackMax > 120 ? 'medium' : 'low',
      title: 'Rack weight and floor loading',
      detail: `The densest rack draws ${rackMax.toFixed(1)} kW; liquid-cooled HGX racks plus coolant commonly exceed 1,500 kg.`,
      mitigation: 'Confirm rack weights with the OEM and the slab rating with a structural engineer.',
    },
  )
  const order = { high: 0, medium: 1, low: 2 }
  return out.sort((a, b) => order[a.severity] - order[b.severity])
}

export interface Assumption {
  area: string
  item: string
  value: string
  status: 'datasheet' | 'reported' | 'assumption' | 'shell' | 'brief'
  validate: string
}

export function assumptions(d: FacilityDesign): Assumption[] {
  const fl = FLUIDS[d.cooling.fluidId]
  const sys = Object.values(SYSTEMS).flatMap((s) => [
    { area: s.gpu + ' server', item: 'Max system power (budget)', value: s.maxPowerKw.value, status: s.maxPowerKw.status, validate: s.maxPowerKw.source },
    { area: s.gpu + ' server', item: 'Heat to liquid', value: s.liquidFraction.value, status: s.liquidFraction.status, validate: s.liquidFraction.source },
    { area: s.gpu + ' server', item: 'GPU power', value: s.gpuTdpW.value, status: s.gpuTdpW.status, validate: s.gpuTdpW.source },
    { area: s.gpu + ' server', item: 'PSUs', value: s.psu.value, status: s.psu.status, validate: s.psu.source },
  ])
  const net = Object.values(NETWORK_ITEMS).map((n) => ({ area: 'Network', item: n.name, value: `${n.powerKw.kw} kW`, status: n.powerKw.status, validate: 'Switch vendor datasheet' }))
  const A = (area: string, item: string, value: string, validate: string, status: Assumption['status'] = 'assumption') => ({ area, item, value, status, validate })
  return [
    ...sys,
    ...net,
    A('Coolant', fl.name, `ρ ${fl.rho} kg/m³, cp ${fl.cp} J/(kg·K)`, 'Fluid supplier data at operating temperature; OEM-approved fluid list'),
    A('Cold plate', 'GPU case-to-coolant resistance', `${ASSUME.plateRthKW} K/W at ${ASSUME.plateRefLpm} L/min`, 'OEM cold-plate thermal resistance curve'),
    A('CDU', 'Rating basis', `${ASSUME.designDeltaTK} K ΔT, ${ASSUME.ratedApproachK} K approach, ${ASSUME.designDpBar} bar loop Δp`, 'CDU manufacturer selection software / datasheet'),
    A('CDU', 'Pumps', `duty + standby; one pump ${ASSUME.singlePumpFlowAtFull} × design flow at 100 % speed; η ${ASSUME.pumpEfficiency}`, 'CDU pump curves'),
    A('Rack', 'Manifold / QD rated flow', `${RACK_MANIFOLD_LPM} L/min`, 'Rack manifold and quick-disconnect datasheets'),
    A('Rack', 'Rated rack power', `${DEFAULT_ALARM_CFG.rackCapKw} kW`, 'Rack PDU and circuit ratings'),
    A('Plant', 'Dry coolers', `UA ${d.cooling.dryUaKwK} kW/K at full fan speed`, 'Dry-cooler selection at site design conditions (incl. altitude, fouling)'),
    A('Plant', 'Trim chillers', `${d.cooling.chillers} × ${d.cooling.chillerKw} kW, COP ${PLANT.chillerCop}`, 'Chiller selection at design leaving-water and ambient temperatures'),
    A('Plant', 'Buffer volume / control', `${PLANT.bufferM3} m³, τ ${PLANT.ctrlTauS} s`, 'Mechanical design and controls sequence'),
    A('Plant', 'Mechanical overheads', `heat rejection ${PWR.rejectKwPerKw} kW/kW liquid; air ${PWR.airKwPerKw} kW/kW air heat; misc ${PWR.miscKwPerKw} kW/kW IT`, 'Mechanical design energy model'),
    A('Electrical', 'Transformer / generator per side', `${PWR.txKva} kVA / ${PWR.genKw} kW`, 'Fixed by the hall shell', 'shell'),
    A('Electrical', 'UPS', `${PWR.upsModuleKw} kW modules, efficiency curve peak ${(Math.max(...PWR.upsEffCurve.map((x) => x[1])) * 100).toFixed(1)} %`, 'UPS manufacturer efficiency and runtime data'),
    A('Electrical', 'Power factor / LV voltage', `PF ${PWR.pf}, ${PWR.lvV} V`, 'Electrical design'),
    A('Electrical', 'Busway impedance', `${PWR.buswayMohmPerM} mΩ/m, ${PWR.buswayLenM} m`, 'Busway manufacturer data and actual route lengths'),
    A('Workload', 'Synchronous job model', `stalled GPUs at ${JOB.stallPowerFrac * 100} % of TDP; restart ${JOB.restartS} s`, 'Measured workload behaviour'),
    A('Brief', 'Design conditions', `normal ${BRIEF.normalAmbientC} °C, design day ${BRIEF.designAmbientC} °C dry bulb`, 'Site climate data (e.g. ASHRAE extreme design conditions)', 'brief'),
    A('Brief', 'GPU temperature limits', `warning ${DEFAULT_ALARM_CFG.gpuWarnC} °C, throttle 85 °C, shutdown 95 °C`, 'NVIDIA / OEM thermal specifications for the GPU and cold plate'),
  ]
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const n0 = (x: number) => x.toLocaleString('en-GB', { maximumFractionDigits: 0 })
const n1 = (x: number) => x.toLocaleString('en-GB', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const table = (head: string[], rows: (string | number)[][], cls = '') =>
  `<table class="${cls}"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${typeof c === 'number' ? c : c}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`
const badge = (s: string) => `<span class="b b-${s}">${esc(s.toUpperCase())}</span>`

export function buildReport(d: FacilityDesign, ev: Evaluation, results: ScenarioResult[] | null, resultsCurrent: boolean): string {
  const t = ev.totals
  const fl = FLUIDS[d.cooling.fluidId]
  const date = new Date().toISOString().slice(0, 10)
  const failing = ev.checks.filter((c) => c.status === 'fail').length
  const simOk = !!results && resultsCurrent && results.every((r) => r.pass !== false)
  const accepted = failing === 0 && simOk
  const rk = risks(ev, resultsCurrent ? results : null)
  const worst = ev.rows.reduce((m, r) => (r.liquidKw > m.liquidKw ? r : m))
  const mdot = (worst.liquidKw * 1000) / (fl.cp * worst.deltaT)

  const css = `body{font:13px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d232b;max-width:1000px;margin:32px auto;padding:0 24px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 8px;border-bottom:2px solid #1d232b;padding-bottom:3px}h3{font-size:13px;margin:16px 0 6px}
table{border-collapse:collapse;width:100%;margin:6px 0 10px;font-size:12px}th,td{border:1px solid #c9cfd6;padding:3px 6px;text-align:left;vertical-align:top}th{background:#eef1f4}
td.n,th.n{text-align:right}.muted{color:#5b6672}.b{font-size:10px;font-weight:700;padding:1px 5px;border-radius:3px}.b-pass{background:#d7f2e1;color:#0f5a2d}.b-warn{background:#fdf0cf;color:#7a5300}.b-fail{background:#fbd9d6;color:#8a1b12}
.b-high{background:#fbd9d6;color:#8a1b12}.b-medium{background:#fdf0cf;color:#7a5300}.b-low{background:#e5e9ee;color:#36404a}.b-info{background:#e5e9ee;color:#36404a}
.box{border:1px solid #c9cfd6;border-radius:4px;padding:10px 12px;margin:10px 0;background:#fafbfc}.warn{border-color:#e0b44a;background:#fffaf0}
code{font-family:ui-monospace,Menlo,monospace;font-size:12px}@media print{body{margin:0}h2{break-after:avoid}table{break-inside:auto}}`

  const sec = (n: number, title: string, body: string) => `<h2>${n}. ${esc(title)}</h2>${body}`

  const rowsCfg = ROW_KEYS_ALL.map((k) => {
    const ids = d.rows[k]
    const counts = new Map<string, number>()
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
    const r = ev.rows.find((x) => x.key === k)!
    return [
      `Pod ${k[0]} · row ${k[1]}`,
      [...counts].map(([id, n]) => `${n} × ${esc(templateOf(d, id)?.name ?? id)}`).join('<br>'),
      r.racks,
      r.gpus,
      n0(r.itKw),
    ]
  })

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.name)} · engineering report</title><style>${css}</style></head><body>
<h1>${esc(d.name)}</h1>
<div class="muted">Engineering design report · ${esc(BRIEF.title)} · ${date}${d.author ? ` · ${esc(d.author)}` : ''}</div>
<div class="box warn"><b>Educational design.</b> Produced with an interactive learning simulator. Calculations use simplified educational models and the assumptions listed in section 9; they are <b>not</b> OEM-certified engineering calculations. Every item in section 9 must be validated against manufacturer documentation and by qualified professional engineers before use.</div>

${sec(1, 'Summary', `
<p>Design status: ${accepted ? badge('pass') + ' meets the brief in every capacity check and every required simulation' : badge('fail') + ` ${failing} capacity check(s) failed${!results ? '; simulation suite not run' : !resultsCurrent ? '; simulation results are out of date for this design' : simOk ? '' : '; one or more required simulations failed'}`}.</p>
${table(['Item', 'Value'], [
  ['Racks', `${t.racks} in 4 rows (2 pods)`],
  ['Servers', `${t.b200Servers} × HGX B200 8-GPU · ${t.b300Servers} × HGX B300 8-GPU`],
  ['GPUs', `${n0(t.gpus)} (${n0(t.b200Gpus)} B200 · ${n0(t.b300Gpus)} B300)`],
  ['FP8 dense compute (GPU peak, NVIDIA)', `${n0(t.pfp8DensePf)} PFLOPS`],
  ['IT power at 100 % load', `${n0(t.itKw)} kW`],
  ['Facility power / PUE (normal day)', `${n0(t.facilityKw)} kW / ${t.pue.toFixed(3)}`],
  ['Liquid / air heat', `${n0(t.liquidKw)} kW / ${n0(t.airKw)} kW`],
  ['Hottest GPU (steady, normal day)', `${n1(t.gpuMaxC)} °C`],
])}`)}

${sec(2, 'Brief and site shell', `<p>${BRIEF.text.map(esc).join('</p><p>')}</p><ul>${BRIEF.shell.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
<p>Requirements: ≥ ${n0(BRIEF.minGpus)} GPUs with ≥ ${BRIEF.minEachType} of each type; GPUs below ${BRIEF.gpuLimitC} °C and setpoints held in normal operation and on a ${BRIEF.designAmbientC} °C day with one chiller out; survive a CDU pump trip, the loss of one UPS side and a utility outage without losing GPUs; PUE ≤ ${BRIEF.pueMax} on a normal day; ≥ ${BRIEF.batteryMinMin} min battery ride-through.</p>`)}

${sec(3, 'Final configuration', `
<h3>Rack builds</h3>
${table(['Build', 'Servers', 'GPUs', 'Power kW', 'Liquid / air kW', 'Flow at 10 K L/min', 'U used', 'Racks'], ev.templates.map((x) => [esc(x.t.name), `${x.t.b200} × B200 · ${x.t.b300} × B300`, x.b.gpuCount, n1(x.b.powerKw), `${n1(x.b.liquidHeatKw)} / ${n1(x.b.airHeatKw)}`, n0(x.b.flowLpm), `${x.b.usedU} / ${x.b.totalU}`, x.racks]))}
<p class="muted">Each server holds one GPU type only (8 × B200 or 8 × B300). B200 and B300 GPUs are never mixed inside one HGX server.</p>
<h3>Row layout</h3>
${table(['Row', 'Racks', 'Count', 'GPUs', 'IT kW'], rowsCfg)}
<h3>Cooling and plant</h3>
${table(['Parameter', 'Value'], [
  ['Secondary (TCS) fluid', esc(fl.name)],
  ['CDU', `one per row, ${d.cooling.cduCapacityKw} kW rated (${ASSUME.designDeltaTK} K ΔT, ${ASSUME.ratedApproachK} K approach), duty + standby pumps${d.cooling.runBoth ? ', both running' : ''}`],
  ['TCS supply setpoint', `${d.cooling.tcsSupplySetC} °C`],
  ['CDU pump speed', `${d.cooling.pumpSpeedPct} %`],
  ['Facility water (FWS) supply setpoint', `${d.cooling.fwsSupplyC} °C`],
  ['Dry coolers', `UA ${d.cooling.dryUaKwK} kW/K`],
  ['Trim chillers', `${d.cooling.chillers} × ${d.cooling.chillerKw} kW`],
])}
<h3>Electrical</h3>
${table(['Parameter', 'Value'], [
  ['Topology', '2N: two independent sides, each server fed from both (2 PSUs per side)'],
  ['UPS per side', `${d.elec.upsModules} × ${PWR.upsModuleKw} kW modules (${n0(t.upsCapKw)} kW), ${d.elec.upsMode === 'eco' ? 'eco mode' : 'double conversion'}`],
  ['Battery per side', `${d.elec.batteryKwh} kWh usable`],
  ['Busway per row per side', `${d.elec.buswayRatingA} A`],
  ['CDU pumps on UPS', d.elec.pumpsOnUps ? 'yes' : 'no'],
])}`)}

${sec(4, 'Power budget (100 % IT load, normal day)', `
${table(['Row', 'Racks', 'GPUs', 'IT kW', 'Busway A per side (normal)', 'Busway A one side (2N)', 'Rating A'], ev.rows.map((r) => [r.key, r.racks, r.gpus, n0(r.itKw), n0(r.busAmpsNormal), n0(r.busAmps2N), d.elec.buswayRatingA]))}
${table(['Item', 'kW'], [
  ['GPU power (nominal)', n0(t.gpuKw)],
  ['IT load (servers + network)', n0(t.itKw)],
  ['Electrical losses (PSU, busway, UPS, transformer)', n0(t.lossKw)],
  ['CDU pumps', n0(t.pumpKw)],
  ['Mechanical (heat rejection, air, chillers, misc incl. pumps)', n0(t.mechKw)],
  ['Total facility', n0(t.facilityKw)],
  ['PUE', t.pue.toFixed(3)],
  ['UPS load if one side is lost', `${n0(t.upsLoadKw2N)} of ${n0(t.upsCapKw)}`],
  ['Battery ride-through at that load', `${n1(t.batteryMin)} min`],
])}`)}

${sec(5, 'Thermal budget', `
${table(['Row', 'Liquid kW', 'Air kW', 'CDU use', 'Required flow at 10 K', 'Flow L/min', 'ΔT K', 'Loop Δp bar', 'Pumps kW', 'One pump L/min', 'Setpoint'], ev.rows.map((r) => [r.key, n0(r.liquidKw), n0(r.airKw), `${n0(r.cduUtilPct)} %`, n0(r.reqFlowLpm), n0(r.flowLpm), n1(r.deltaT), r.dpBar.toFixed(2), n1(r.pumpKw), n0(r.onePumpLpm), r.setpointHeld ? 'held' : '<b>lost</b>']))}
${table(['Facility heat rejection', 'kW'], [
  ['Heat to facility water (all CDUs)', n0(ev.plant.heatKw)],
  [`Dry coolers at ${BRIEF.normalAmbientC} °C`, n0(ev.plant.dryNormalKw)],
  [`Dry coolers at ${BRIEF.designAmbientC} °C`, n0(ev.plant.dryDesignKw)],
  ['Chillers installed / with one out (N−1)', `${n0(ev.plant.chillerKw)} / ${n0(ev.plant.chillerN1Kw)}`],
  [`Capacity at ${BRIEF.designAmbientC} °C, N−1`, n0(ev.plant.capN1DesignKw)],
  ['Margin', n0(ev.plant.marginKw)],
])}
<p class="muted">Facility-water flow ${n0(t.fwsFlowLpm)} L/min, return ${n1(t.fwsReturnC)} °C. Dry-cooler capacity is estimated at the FWS return temperature with the plant at setpoint; on a hot day the plant runs warmer and the dry coolers reject more, which the simulation (section 7) captures.</p>`)}

${sec(6, 'Key calculations', `
<div class="box"><b>Heat transfer: Q = ṁ × c<sub>p</sub> × ΔT</b><br>
Q heat carried by the coolant [W] · ṁ mass flow [kg/s] · c<sub>p</sub> specific heat capacity [J/(kg·K)] · ΔT supply-to-return temperature rise [K]. Volumetric flow V̇ = ṁ / ρ [m³/s] (× 60 000 for L/min).<br>
Row ${worst.key}: Q = ${n0(worst.liquidKw)} kW, c<sub>p</sub> = ${fl.cp} J/(kg·K), ΔT = ${n1(worst.deltaT)} K → ṁ = ${n0(worst.liquidKw * 1000)} / (${fl.cp} × ${n1(worst.deltaT)}) = ${mdot.toFixed(2)} kg/s → V̇ = ${mdot.toFixed(2)} / ${fl.rho} × 60 000 = ${n0((mdot / fl.rho) * 60000)} L/min.</div>
<div class="box"><b>Three-phase current: I = P / (√3 × V<sub>LL</sub> × PF)</b><br>
Row ${worst.key} on one side: ${n0(worst.itKw)} kW / (1.732 × ${PWR.lvV} V × ${PWR.pf}) ≈ ${n0((worst.itKw * 1000) / (Math.sqrt(3) * PWR.lvV * PWR.pf))} A (simulated incl. losses: ${n0(worst.busAmps2N)} A) against a ${d.elec.buswayRatingA} A busway.</div>
<div class="box"><b>Pump power: P = V̇ × Δp / η</b><br>
Row ${worst.key}: ${n0(worst.flowLpm)} L/min × ${worst.dpBar.toFixed(2)} bar / ${ASSUME.pumpEfficiency} = ${n1(worst.pumpKw)} kW. Δp scales with V̇², so pump power scales with V̇³.</div>
<div class="box"><b>GPU case temperature: T<sub>case</sub> = T<sub>coolant</sub> + P × R<sub>th</sub></b><br>
R<sub>th</sub> = ${ASSUME.plateRthKW} K/W at ${ASSUME.plateRefLpm} L/min per plate, ∝ flow<sup>−0.8</sup>. Hottest GPU in steady state ${n1(t.gpuMaxC)} °C.</div>
<div class="box"><b>PUE = total facility power / IT power</b> = ${n0(t.facilityKw)} / ${n0(t.itKw)} = ${t.pue.toFixed(3)}.</div>
<h3>Capacity checks</h3>
${table(['Group', 'Check', 'Value', 'Limit', 'Result'], ev.checks.map((c) => [c.group, esc(c.label), esc(c.value), esc(c.limit), badge(c.status)]))}`)}

${sec(7, 'Simulation results', !results ? '<p><b>The simulation suite has not been run for this design.</b></p>' : `${resultsCurrent ? '' : '<div class="box warn">These results were produced for an earlier version of the design and are out of date.</div>'}
<p class="muted">Coupled transient simulation (thermal, hydraulic, electrical, alarms) of the design, using the simulator’s educational models.</p>
${results
  .map(
    (r) => `<h3>${esc(r.title)} ${r.pass === null ? badge('info') : badge(r.pass ? 'pass' : 'fail')}</h3><p class="muted">${esc(r.what)} Simulated ${r.simS} s.</p>
${r.criteria.length ? `<ul>${r.criteria.map((c) => `<li>${c.ok ? '✓' : '✗'} ${esc(c.label)}</li>`).join('')}</ul>` : ''}
${table(['Measure', 'Value'], r.metrics.map(([a, b]) => [esc(a), esc(b)]))}${r.notes.map((n) => `<p>${esc(n)}</p>`).join('')}`,
  )
  .join('')}`)}

${sec(8, 'Identified risks', table(['Severity', 'Risk', 'Detail', 'Mitigation'], rk.map((r) => [badge(r.severity), esc(r.title), esc(r.detail), esc(r.mitigation)])))}

${sec(9, 'Assumptions and items requiring validation', `<p>Status: <b>Datasheet</b> = on an NVIDIA product page or datasheet; <b>Verify</b> = publicly reported, confirm against current manufacturer documentation; <b>Assumption</b> = educational value, replace with manufacturer data; <b>Shell / Brief</b> = fixed by this exercise.</p>
${table(['Area', 'Item', 'Value used', 'Status', 'Validate against'], assumptions(d).map((a) => [esc(a.area), esc(a.item), esc(a.value), a.status === 'shell' || a.status === 'brief' ? a.status : STATUS_LABEL[a.status], esc(a.validate)]))}
<p><b>Items requiring professional engineering validation:</b> structural floor loading; CDU, dry-cooler and chiller selections at site conditions; hydraulic design (pipe sizing, balancing, pressure classes, expansion, water treatment); electrical design (fault levels, selectivity and coordination, earthing, cable/busway sizing, arc flash); generator fuel autonomy; fire detection and suppression; leak detection and drainage; controls and sequences of operation; local codes and permits.</p>`)}

${d.notes ? sec(10, 'Designer’s notes', `<p>${esc(d.notes).replace(/\n/g, '<br>')}</p>`) : ''}
<p class="muted" style="margin-top:30px">Hardware references: NVIDIA DGX B200 / DGX B300 product pages and user guides; NVIDIA Technical Blog “Inside NVIDIA Blackwell Ultra”; OEM liquid-cooled HGX datasheets as cited per value.</p>
</body></html>`
  return html
}
