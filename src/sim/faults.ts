/**
 * Fault laboratory (Stage 7): what can be broken, and the engineering briefing for each fault.
 *
 * A fault never sets a displayed value directly. It changes a physical parameter of the models
 * (pump availability, flow resistance, heat-exchanger UA, chiller capacity, PSU count, switch state,
 * installed servers…), and the thermal, electrical and alarm models work out the consequences.
 *
 * Severity constants below are EDUCATIONAL ASSUMPTIONS, not OEM failure data.
 */
import { RACK_BY_ID } from '../data/layout'
import type { CoolingParams } from './cooling'
import type { ElecParams } from './power'

export type CduFaultMode = 'valve' | 'fouling' | 'trip'

export interface FaultParams {
  /** per row: CDU pump A / B mechanically tripped (motor overload, seized bearing…) */
  pumpTrip: Record<string, [boolean, boolean]>
  /** per row: fraction of the CDU strainer area blocked, 0–0.95 */
  blockCdu: Record<string, number>
  /** per rack: fraction of the rack supply hose / valve area blocked, 0–1 */
  blockRack: Record<string, number>
  /** per row: CDU fault mode */
  cdu: Record<string, CduFaultMode>
  /** trim chillers out of service, 0–2 */
  chillersFailed: number
  /** per server item id: multiplier on the GPU cold-plate thermal resistance */
  gpuHot: Record<string, number>
  /** per server item id: failed PSUs, 1–4 (PSU1, PSU2 are on feed A; PSU3, PSU4 on feed B) */
  psuFailed: Record<string, number>
  /** failed switches: `leaf:<row>` (compute-fabric leaf in the row's network rack) or a ToR item id */
  switchDown: string[]
  /** per rack: extra HGX servers installed in the free U35–U42 space */
  extraServers: Record<string, number>
}

export const NO_FAULTS: FaultParams = {
  pumpTrip: {},
  blockCdu: {},
  blockRack: {},
  cdu: {},
  chillersFailed: 0,
  gpuHot: {},
  psuFailed: {},
  switchDown: [],
  extraServers: {},
}

export const FAULT_ASSUME = {
  /** CDU heat-exchanger UA left after heavy fouling */
  foulingUaFrac: 0.3,
  /** local-loss scaling for a partly blocked rack hose/valve: K = c·((1/(1−b))² − 1) */
  rackBlockC: 0.25,
}

/** Flow fraction a rack branch keeps when a fraction `b` of its hose/valve area is blocked. */
export function rackFlowFactor(b: number) {
  if (b >= 0.999) return 0
  if (b <= 0) return 1
  const k = FAULT_ASSUME.rackBlockC * ((1 / (1 - b)) ** 2 - 1)
  return 1 / Math.sqrt(1 + k)
}

/** System-resistance multiplier for a CDU strainer with fraction `b` blocked (it carries `share` of design Δp when clean). */
export function strainerKMult(b: number, share: number) {
  if (b <= 0) return 1
  const bb = Math.min(0.95, b)
  return 1 + share * ((1 / (1 - bb)) ** 2 - 1)
}

/** Pod affected by a switch id. */
export function switchPod(id: string) {
  if (id.startsWith('leaf:')) return Number(id[5])
  return RACK_BY_ID.get(id.replace(/-TOR$/, ''))?.pod ?? 0
}

export function switchLabel(id: string) {
  if (id.startsWith('leaf:')) return `Compute-fabric leaf, NET-P${id[5]}${id[6]}`
  const rack = RACK_BY_ID.get(id.replace(/-TOR$/, ''))
  return `Frontend ToR switch, rack ${rack?.label ?? id} (pod ${rack?.pod})`
}

export function serverLabel(itemId: string) {
  const rack = RACK_BY_ID.get(itemId.replace(/-S\d+$/, ''))
  const item = rack?.items.find((i) => i.id === itemId)
  return rack && item ? `${rack.label} U${item.u} (pod ${rack.pod})` : itemId
}

/* ───────── catalogue ───────── */

export type FaultId = 'pump' | 'leak' | 'block' | 'gpu-hot' | 'cdu' | 'chiller' | 'ups' | 'psu' | 'switch' | 'rack-power'

export interface FaultDef {
  id: FaultId
  n: number
  title: string
  system: 'Cooling' | 'Facility' | 'Power' | 'Network' | 'Compute'
  /** one line: what to watch while it runs */
  watch: string
  what: string
  why: string[]
  affected: string[]
  response: string[]
  diagnose: string[]
  prevent: string[]
}

export const FAULTS: FaultDef[] = [
  {
    id: 'pump',
    n: 1,
    title: 'Cooling pump failure',
    system: 'Cooling',
    watch: 'Row flow on the dashboard, pump states in the CDU, GPU case temperature during the failover gap.',
    what: 'A CDU circulation pump stops. With one pump failed the standby pump starts after a detection delay. With both failed the row has no coolant flow.',
    why: [
      'Motor overload or thermal trip (often after a bearing starts to fail and the current rises).',
      'Seized bearing or failed mechanical seal; cavitation damage from low suction pressure.',
      'Variable-speed drive (VFD) fault, or loss of the drive’s power supply.',
      'Running dry after the loop lost coolant (see fault 2).',
    ],
    affected: [
      'The row’s technology cooling system (TCS) loop: flow, pressure and ΔT.',
      'Every cold plate in the row (GPU and CPU), so every server in the row.',
      'The CDU heat exchanger, whose duty drops while flow is low.',
    ],
    response: [
      'Flow drops along the pump’s spin-down curve. The return temperature and GPU case temperatures start to rise within seconds.',
      'After the failover delay (5 s in this model) the standby pump starts and flow recovers. Redundancy is now lost (N instead of N+1).',
      'With both pumps failed the GPUs throttle and then shut down to protect themselves. Their power drops, so the electrical load drops too.',
    ],
    diagnose: [
      'CDU alarm: pump fault / VFD fault code, with the motor current trend before the trip.',
      'Flow meter and differential pressure across the pump: zero head means the pump is not turning.',
      'Check the pump’s power supply (which side feeds it) before assuming a mechanical failure.',
      'Vibration and bearing temperature history; listen for noise and look for seal weeping.',
    ],
    prevent: [
      'N+1 pumps with automatic, tested failover; the failover time must be short compared with the GPUs’ thermal time constant.',
      'Feed duty and standby pumps from different power sides.',
      'Condition monitoring (vibration, current, bearing temperature) and planned seal and bearing replacement.',
      'Keep suction pressure up (expansion-tank pre-charge) to avoid cavitation.',
    ],
  },
  {
    id: 'leak',
    n: 2,
    title: 'Coolant leakage',
    system: 'Cooling',
    watch: 'Expansion-tank level and litres lost on the Rows tab, the puddle under the rack, then the low-level pump trip.',
    what: 'Coolant escapes from the loop at a rack (a quick-disconnect, hose, fitting or manifold joint). The loop loses inventory, and the leak-detection rope under the rack raises an alarm once it is wet.',
    why: [
      'A quick-disconnect (QD) not fully latched, or a damaged QD seal after many connect cycles.',
      'A hose or fitting damaged during server installation or maintenance.',
      'O-ring degradation from coolant chemistry (glycol breakdown, wrong inhibitors) or from thermal cycling.',
      'Overpressure: a closed valve against a running pump, or thermal expansion with an under-sized expansion tank.',
    ],
    affected: [
      'The rack where the coolant escapes: wet floor and electrical risk to PDUs and cabling under it.',
      'The row’s CDU: its expansion-tank level falls as inventory is lost.',
      'If the tank runs nearly dry the CDU stops its pumps, so the whole row loses cooling (fault 1 follows).',
    ],
    response: [
      'The rope sensor alarms once about 0.5 L has reached it.',
      'The CDU tank level falls in proportion to the leak rate. At the low-level threshold a warning is raised.',
      'At low-low level the CDU stops its pumps to stop them running dry. The GPUs in the row then overheat and shut down.',
    ],
    diagnose: [
      'Leak-detection zone in alarm: go to the rack it names and look under it and behind the rear door.',
      'The tank level trend gives the leak rate: litres per minute = level change × tank volume ÷ time.',
      'Pressure decay test on an isolated section to find which branch leaks.',
      'Check coolant chemistry (pH, glycol %) when seals fail repeatedly.',
    ],
    prevent: [
      'Leak-detection rope under every rack and the CDU, wired to automatic isolation valves on the rack supply and return.',
      'Use dripless QDs, and follow an inspection procedure after every server move.',
      'Low-pressure (negative-pressure) loop designs reduce the leak rate at a breach.',
      'Monitor tank level trends, and keep make-up coolant and spill kits on site.',
    ],
  },
  {
    id: 'block',
    n: 3,
    title: 'Blocked coolant pipe',
    system: 'Cooling',
    watch: 'CDU discharge pressure and strainer Δp (CDU blockage), or one rack’s GPU temperatures while the row flow looks normal (rack blockage).',
    what: 'Part of the flow path is obstructed. Either the CDU strainer clogs, which restricts the whole row, or one rack’s supply hose or valve is restricted, which starves only that rack.',
    why: [
      'Debris left in new pipework (weld slag, PTFE tape, swarf) collects in the strainer after commissioning.',
      'Corrosion products or biological growth when the coolant chemistry is not maintained.',
      'A rack isolation valve left partly closed after maintenance, or a kinked hose.',
      'Fine particles clogging the micro-channels of cold plates (their fins are fractions of a millimetre wide).',
    ],
    affected: [
      'CDU strainer: the whole row’s flow falls and the pump runs back on its curve to a higher head.',
      'Rack hose: only that rack’s cold plates lose flow. The other racks gain a little flow, so the row totals hardly change.',
    ],
    response: [
      'Higher system resistance moves the pump operating point to lower flow and higher head. Discharge pressure rises while flow falls.',
      'With less flow, each GPU’s cold plate runs warmer: the coolant heats up more and the plate’s thermal resistance rises (R ∝ V̇^−0.8).',
      'A rack-level blockage is not visible in the row flow. It shows only as that rack’s GPUs running hotter than their neighbours.',
    ],
    diagnose: [
      'Strainer differential pressure (ΔP) above its clean value.',
      'Pump head up while flow is down: the operating point has moved along the pump curve.',
      'For one hot rack: compare its GPU temperatures with neighbours at the same load, then check the rack valves and the manifold flow indicator.',
      'Thermal imaging of hoses and manifolds; a cold return hose shows a branch with little heat pickup and little flow.',
    ],
    prevent: [
      'Flush and filter the loop before connecting servers. Commission it with fine temporary strainers.',
      'Trend strainer ΔP and change filters on condition.',
      'Keep coolant chemistry in specification (filtration, inhibitors, biocide).',
      'Valve line-up checklists after maintenance; lockable rack valves; per-rack flow meters.',
    ],
  },
  {
    id: 'gpu-hot',
    n: 4,
    title: 'High GPU temperature',
    system: 'Compute',
    watch: 'That server’s GPU case temperature against its rack neighbours, the throttling state, and the job’s GPU utilisation.',
    what: 'One server’s GPUs run much hotter than identical servers at the same load and coolant conditions: the cold plate no longer transfers heat well.',
    why: [
      'Thermal interface material (TIM) pump-out or dry-out after thermal cycling.',
      'A cold plate fitted with poor contact pressure (uneven screw torque) after a repair.',
      'Air trapped in the cold plate after a server was connected without proper venting.',
      'Local fouling of the cold-plate micro-channels. (A cooling-wide cause, such as a high supply setpoint, would heat every GPU instead.)',
    ],
    affected: [
      'The GPUs of that server; their HBM and voltage regulators run hotter too.',
      'The training job: in a synchronous job one throttled server slows every GPU in the job, because each step waits for the slowest rank.',
    ],
    response: [
      'Case temperature rises by roughly P × ΔR. With R three times worse, a 1 kW GPU runs about 40 K hotter.',
      'Above the throttle temperature the GPU lowers its clocks and power to hold temperature. Above the shutdown temperature it powers off to protect itself.',
      'A shutdown GPU removes a rank from the job, so the whole pod’s job stalls until the server is reset.',
    ],
    diagnose: [
      'Compare against peers: same rack, same load, same coolant temperature, but higher temperature. Then the fault is local to the server or cold plate.',
      'Read GPU telemetry (nvidia-smi / DCGM): temperature, power, clock-throttle reasons.',
      'Check the cold-plate inlet and outlet temperatures; a small ΔT across a hot GPU points to poor contact, not low flow.',
      'Inspect and re-apply the TIM per the OEM procedure.',
    ],
    prevent: [
      'Follow the OEM torque sequence and TIM specification when servicing cold plates.',
      'Vent and fill procedures for newly connected servers.',
      'Fleet analytics: flag GPUs whose temperature-versus-power slope drifts from their peers.',
      'Burn-in tests after any cold-plate service.',
    ],
  },
  {
    id: 'cdu',
    n: 5,
    title: 'CDU failure',
    system: 'Cooling',
    watch: 'FWS control valve position, HX approach temperature, TCS supply against its setpoint, and CDU alarms.',
    what: 'The coolant distribution unit stops removing heat from the row, even though its pumps may still run. Three modes: control valve stuck closed, heat-exchanger fouling, or a controller fault that stops the whole unit.',
    why: [
      'Valve actuator failure: power loss to a fail-closed actuator, a stripped linkage, or a failed positioner.',
      'Heat-exchanger fouling: scale or debris on the facility-water side reduces the heat-transfer coefficient (UA).',
      'Controller or PLC failure, a lost sensor causing a protective stop, or a firmware fault.',
    ],
    affected: [
      'The row’s TCS loop temperatures and every server in the row.',
      'Facility water: that CDU stops drawing FWS flow, so the plant sees less load.',
    ],
    response: [
      'Valve stuck closed: no facility water flows through the heat exchanger. The loop keeps circulating but heats up at a rate of load ÷ loop heat capacity.',
      'Fouling: the PI controller opens the valve fully to compensate. Once it saturates at 100 %, the supply temperature drifts above setpoint and the approach temperature widens.',
      'Controller fault: the pumps stop and the valve closes. The row loses both flow and heat rejection.',
    ],
    diagnose: [
      'Valve position feedback against the commanded position (stuck closed shows commanded 100 %, actual 0 %).',
      'HX approach (TCS supply − FWS supply) at full valve opening, compared with the commissioning value.',
      'FWS ΔT and flow at the CDU; the CDU event log and controller diagnostics.',
    ],
    prevent: [
      'N+1 CDUs per row, or cross-connected rows, so one CDU can be lost.',
      'Fail-safe actuator positions chosen deliberately (fail open on FWS valves), with position feedback alarms.',
      'Water treatment and filtration on the FWS side; trend the approach temperature to schedule cleaning.',
      'Redundant controllers and sensors; tested manual override.',
    ],
  },
  {
    id: 'chiller',
    n: 6,
    title: 'Chiller failure',
    system: 'Facility',
    watch: 'Facility water supply temperature, chiller and free-cooling duty (Cooling tab → heat rejection plant), then the CDU setpoints.',
    what: 'One or both trim chillers in the facility water plant stop. On a cool day the dry coolers carry the load alone. On a hot day the plant cannot hold the facility water temperature.',
    why: [
      'Compressor failure, refrigerant leak, or a high-pressure trip (often on a hot day with fouled condensers).',
      'Loss of the chiller’s power supply or control.',
      'Condenser-side problems: fans failed or the cooling-tower water supply lost.',
    ],
    affected: [
      'The whole site: all CDUs share the facility water system.',
      'CDU approach and supply temperatures, and therefore every GPU’s temperature.',
      'PUE: compressor power disappears, but only because heat is no longer being removed.',
    ],
    response: [
      'The plant still rejects UA × (T_return − T_outdoor) through the dry coolers. The shortfall heats the facility-water buffer at (Q_in − Q_out) ÷ C.',
      'The FWS supply temperature rises until the dry coolers alone can reject the load. That takes minutes, because the buffer tank stores heat.',
      'When FWS supply + CDU approach exceeds the TCS setpoint, the CDU valves open fully and the TCS supply drifts up. GPU temperatures follow.',
    ],
    diagnose: [
      'Chiller alarm or BMS status; FWS supply temperature trending above setpoint.',
      'Plant heat balance: the duty of the remaining heat-rejection units against the IT heat load.',
      'Check the outdoor temperature. Free-cooling capacity falls as it rises.',
    ],
    prevent: [
      'N+1 chillers or heat-rejection units, sized for the design hot day (extreme-weather data such as ASHRAE 0.4 %).',
      'A higher facility-water temperature design (W32 / W40 classes) so dry coolers carry more hours without compressors.',
      'Thermal storage (chilled-water tanks) for ride-through. Load-shed procedures: lower IT power before the GPUs throttle.',
    ],
  },
  {
    id: 'ups',
    n: 7,
    title: 'UPS failure',
    system: 'Power',
    watch: 'UPS state on the Power tab, busway currents on the other side, B300 power caps, and the CDU pump on the failed side.',
    what: 'One side’s UPS fails. In the first mode it transfers to static bypass and the load runs on raw mains, unprotected. In the second mode its output is lost entirely and that whole side goes dead.',
    why: [
      'Inverter or rectifier semiconductor failure, or a DC-capacitor failure.',
      'Control-board fault or firmware error.',
      'Cooling failure in the UPS room causing an over-temperature shutdown.',
      'Output lost when the static bypass switch is itself faulty or opened for maintenance.',
    ],
    affected: [
      'Bypass: nothing drops, but the next utility disturbance on that side reaches the IT load directly.',
      'Output lost: every busway, rack PDU and server PSU on that side, plus the CDU pumps fed from that side.',
    ],
    response: [
      'In a 2N design the other side carries 100 % of the IT load; its busways and UPS see about twice their normal current.',
      'Servers on one feed have half their PSUs. When their demand exceeds the remaining PSU capacity (B300 here), the BMC caps GPU power.',
      'CDU pumps on the dead side stop, and the standby pump on the live side takes over after the failover delay.',
    ],
    diagnose: [
      'UPS alarm log and mimic panel: the mode (online, bypass, off) and the fault code.',
      'Downstream current: busways on the healthy side at about twice their normal current.',
      'Server BMC events: PSU input lost, power capping engaged.',
    ],
    prevent: [
      '2N (or distributed redundant) UPS so either side can carry the whole load, kept below 50 % load each.',
      'Modular UPS with redundant modules; regular maintenance and capacitor or fan replacement.',
      'Test transfers under load. Keep the UPS room cooled and monitored.',
      'Confirm every server and CDU pump is truly dual-corded across sides.',
    ],
  },
  {
    id: 'psu',
    n: 8,
    title: 'Power supply failure',
    system: 'Power',
    watch: 'That server’s PSU card in the inspector (PSUs on line, load per PSU), its GPU power cap, and the server’s alarm.',
    what: 'One or more power supply units in a server fail. Four 6.6 kW PSUs are arranged 2 + 2 across feeds A and B. Losing one leaves redundancy reduced. Losing both on a feed puts the server on one feed. Losing three leaves one PSU, which cannot carry the server.',
    why: [
      'Electrolytic capacitor ageing, fan failure inside the PSU, or a power-semiconductor failure.',
      'Input surges or a PSU not fully seated after maintenance.',
      'Running PSUs hot: the server inlet air or the PSU’s own airflow obstructed.',
    ],
    affected: [
      'That server only. The remaining PSUs share its load, so each runs at higher load and slightly different efficiency.',
      'If a whole feed’s PSUs are gone, the server is also exposed to the loss of the other feed.',
    ],
    response: [
      '1 failed: 3 PSUs share the load. The server keeps running, but an alarm says redundancy is reduced.',
      '2 failed (both on feed A): the server is on feed B only. A B300 server is power-capped, a B200 server is not.',
      '3 failed: one PSU (about 7 kW input) cannot supply a 14–15 kW server. The BMC caps the GPUs hard, or the server shuts down.',
    ],
    diagnose: [
      'BMC / Redfish PSU status and SEL events; the PSU LED (amber).',
      'Per-PSU input power: the survivors carry more each.',
      'Swap test with a known-good PSU (hot-swappable).',
    ],
    prevent: [
      'PSU redundancy sized so that losing one feed still meets the server’s maximum power (check the OEM power-budget tables).',
      'Monitor PSU health and replace on first fault; keep spares on site.',
      'Balanced A/B cabling audits: a PSU plugged into the wrong feed defeats redundancy.',
    ],
  },
  {
    id: 'switch',
    n: 9,
    title: 'Network switch failure',
    system: 'Network',
    watch: 'GPU utilisation and IT power on the dashboard. They collapse even though nothing is wrong with cooling or power. Watch the thermal and electrical transient that follows.',
    what: 'A network switch fails. Each pod runs one synchronous training job, so losing a compute-fabric leaf or a rack’s frontend ToR stalls every GPU in that job, not just the GPUs on that switch.',
    why: [
      'Switch ASIC, PSU or fan failure; a firmware crash.',
      'Optical transceiver or cable failures, which take down links rather than the whole switch.',
      'A configuration change pushed in error (the most common real cause of network outages).',
    ],
    affected: [
      'Compute-fabric leaf (rail-optimised): GPU n of every server in the row loses its backend link, so collective operations (all-reduce) cannot complete.',
      'Frontend ToR: the rack’s servers lose storage and management access, so data loading and checkpointing stop.',
      'Indirectly: the cooling and power systems, because the IT load collapses and then returns.',
    ],
    response: [
      'GPUs wait inside collectives at low power (about 15 % of TDP in this model), so GPU utilisation drops to near zero across the pod.',
      'IT power drops by megawatts within seconds. The CDU valves close as the heat load falls, and the UPS and busway loads drop.',
      'When the switch returns, the job restarts from its last checkpoint (30 s here; minutes in reality). The load steps back up: a large, fast power and thermal swing.',
    ],
    diagnose: [
      'Fabric manager or telemetry: link-down events, switch unreachable.',
      'Job logs: NCCL timeouts or collective errors naming the ranks or links.',
      'Correlate: a pod-wide power drop with no facility alarm points to the workload or network, not the infrastructure.',
    ],
    prevent: [
      'Redundant fabric planes and dual-homed frontend NICs; hot spare switches.',
      'Frequent checkpoints and automatic job restart excluding failed nodes.',
      'Staged, tested configuration changes.',
      'Size the electrical and cooling controls for large, fast load steps (GPU power ramp limits, UPS and generator step-load capability).',
    ],
  },
  {
    id: 'rack-power',
    n: 10,
    title: 'Excessive rack power consumption',
    system: 'Power',
    watch: 'Rack power on the Rows tab against the 140 kW rack rating, rack PDU current, busway load, and the row’s CDU load.',
    what: 'Extra HGX servers were installed in a rack’s free space (U35–U42) without a power and cooling review. The rack now draws more than its design rating.',
    why: [
      'Capacity added without change control: “there is free U space, so it fits”.',
      'Design ratings based on average power, not maximum power. AI training runs GPUs near their TDP for weeks.',
      'Power-capping policies disabled or not applied to new hardware.',
    ],
    affected: [
      'Rack PDUs and their circuits: current rises toward the breaker rating.',
      'The row busway and the UPS: less headroom, so losing one side may now overload the other.',
      'The rack manifold and the row CDU: more heat for the same flow means a higher ΔT and warmer GPUs.',
    ],
    response: [
      'Rack power rises by about 14–15 kW per added server. The rack-power alarm warns at 90 % of the rating and goes critical above it.',
      'Flow is shared by heat, so each server gets a slightly smaller share of the row’s flow. Every GPU in the row runs slightly warmer.',
      'In a 2N design both busways share the load. If one side is lost, the other busway may now exceed its rating and trip.',
    ],
    diagnose: [
      'Rack PDU metering (per-phase current) and DCIM rack power against the rack’s design rating.',
      'Asset audit: compare installed equipment with the approved rack elevation.',
      'Busway and UPS loads checked against the single-side (failure) case, not just normal operation.',
    ],
    prevent: [
      'Change control linking every install to power, cooling and weight budgets.',
      'Rack-level power capping (Redfish / DCIM policies) as a guard rail.',
      'Design to maximum power with diversity agreed explicitly; alarm at 80–90 % of the rating.',
    ],
  },
]

/** Is this fault currently injected? */
export function faultActive(id: FaultId, f: FaultParams, cp: CoolingParams, ep: ElecParams): boolean {
  switch (id) {
    case 'pump':
      return Object.values(f.pumpTrip).some(([a, b]) => a || b)
    case 'leak':
      return cp.leakRackId !== null
    case 'block':
      return Object.values(f.blockCdu).some((b) => b > 0) || Object.values(f.blockRack).some((b) => b > 0)
    case 'gpu-hot':
      return Object.values(f.gpuHot).some((m) => m > 1)
    case 'cdu':
      return Object.keys(f.cdu).length > 0
    case 'chiller':
      return f.chillersFailed > 0
    case 'ups':
      return ep.upsFault.some(Boolean) || ep.upsOutputFail.some(Boolean)
    case 'psu':
      return Object.values(f.psuFailed).some((n) => n > 0)
    case 'switch':
      return f.switchDown.length > 0
    case 'rack-power':
      return Object.values(f.extraServers).some((n) => n > 0)
  }
}
