/* Curriculum modules 7–12. See modulesA.ts for sourcing rules. */
import { FLUIDS } from '../sim/coolant'
import { amps3ph, PWR } from '../sim/power'
import { DEFAULT_COOLING } from '../sim/cooling'
import { allHeld, fx, gpuMax, liveAlarms, noCapped, noCritical, row } from './helpers'
import type { Module } from './types'

const PG = FLUIDS.pg25

export const M7: Module = {
  id: 'm7',
  n: 7,
  title: 'Coolant flow, pressure and thermal calculations',
  minutes: 40,
  objectives: [
    'Calculate ΔT, flow and heat for a loop and relate them to GPU temperatures.',
    'Scale pressure drop with flow.',
    'Calculate GPU case temperature from cold-plate resistance, and how it changes with flow.',
    'Weigh pumping energy against coolant temperature rise.',
  ],
  lesson: [
    {
      h: 'The three-way trade: Q, flow, ΔT',
      p: [
        'For a fixed heat load, ΔT = Q / (ρ·V̇·cp). Halve the flow and ΔT doubles. Designers pick a ΔT (often 8–15 K for TCS loops), then size flow, pipes and pumps.',
        'A higher ΔT means less flow and pump energy, but the last servers in the loop and the return manifold run warmer.',
      ],
    },
    {
      h: 'Pressure drop',
      p: [
        'In turbulent flow, pressure drop scales with the square of flow: Δp₂ = Δp₁·(V̇₂/V̇₁)². The loop’s drop is split across the CDU, headers, rack manifolds, server tubing and, mostly, the cold plates.',
        'Pump hydraulic power = V̇ · Δp. Because Δp ∝ V̇², pumping power ∝ V̇³: more flow gets expensive fast.',
      ],
    },
    {
      h: 'Cold-plate temperature',
      p: [
        'T_case = T_fluid,mean + P · R_th, with R_th ∝ (V̇_plate)^−0.8 near the reference flow (a convection correlation). Halving the flow raises R_th by 2^0.8 = 1.74×.',
        'Example: 1,100 W, R = 0.020 K/W, fluid mean 35 °C → 57 °C. Halve the plate flow → R = 0.0348 K/W → 73.3 °C (and the fluid itself warms more).',
      ],
    },
    {
      h: 'Velocity',
      p: [
        'Velocity v = V̇ / A. Very high velocities erode fittings and add noise and pressure drop; very low velocities let particles settle and air collect. Designers keep velocities within guidance for the pipe material and fluid.',
        'Click any pipe in the hall: the probe card shows its velocity, temperature, flow and pressure.',
      ],
    },
  ],
  examples: [
    { title: 'Doubling flow is not free', text: 'Doubling flow quadruples pressure drop and multiplies pump power by about eight. It lowers GPU temperatures only modestly once R_th and coolant rise are small.' },
    { title: 'Reading probes', text: 'Supply 30 °C, return 36.3 °C on a 950 kW loop: ΔT 6.3 K → flow ≈ 950 000 / (1020 × 3930 × 6.3) × 60 000 ≈ 2,260 L/min. Do the same with the live CDU card values (load, supply, return) and compare with its flow reading.' },
    { title: 'Why the last rack runs warmer', text: 'With equal supply temperature, a rack with less flow per kW heats its coolant more. Balancing valves give each rack flow in proportion to its heat.' },
  ],
  demos: [
    {
      title: 'Slow the pumps',
      text: 'Reduces CDU pump speed from 83 % to 55 %. Watch ΔT rise, flow fall and GPU temperatures climb.',
      acts: [{ do: 'baseline' }, { do: 'speed', x: 10 }, { do: 'cooling', p: { pumpSpeedPct: 55 } }, { do: 'dash', tab: 'rows' }],
      observe: ['Rows tab: ΔT per loop.', 'CDU card: the operating point slides down the system curve.', 'Pump power falls roughly with the cube of speed.', 'Below about 62 % the low-flow warnings appear: the alarm threshold encodes the designer’s minimum flow.'],
    },
    {
      title: 'Probe a cold plate',
      text: 'Opens a B300 server. Click a GPU cold plate: the probe shows plate flow, coolant temperatures and the case temperature.',
      acts: [{ do: 'baseline' }, { do: 'pull', item: 'P2-A02-S3' }, { do: 'chassis' }],
      observe: ['Case − coolant = P × R_th.', 'Change pump speed and re-read the plate.'],
    },
  ],
  calcs: [
    {
      title: 'GPU case temperature vs plate flow',
      formula: 'T_case = T_fluid + P · R_ref · (V̇/V̇_ref)^−0.8',
      inputs: [
        { id: 'p', label: 'GPU power', unit: 'W', min: 100, max: 1400, step: 10, value: 1100 },
        { id: 'r', label: 'R at reference flow', unit: 'K/W', min: 0.005, max: 0.08, step: 0.001, value: 0.02 },
        { id: 'f', label: 'Flow ÷ reference flow', unit: '×', min: 0.2, max: 2, step: 0.05, value: 0.5 },
        { id: 't', label: 'Mean coolant temperature', unit: '°C', min: 15, max: 50, step: 0.5, value: 35 },
      ],
      compute: (v) => {
        const r = v.r * v.f ** -0.8
        const c = v.t + v.p * r
        return { value: c, unit: '°C', digits: 1, working: `R = ${v.r} × ${v.f}^−0.8 = ${fx(r, 4)} K/W → ${v.t} + ${v.p} × ${fx(r, 4)} = ${fx(c, 1)} °C` }
      },
    },
    {
      title: 'Pressure drop and pump power vs flow',
      formula: 'Δp₂ = Δp₁·(V̇₂/V̇₁)² · P_hyd = V̇·Δp',
      inputs: [
        { id: 'q1', label: 'Design flow', unit: 'L/min', min: 100, max: 5000, step: 10, value: 1700 },
        { id: 'p1', label: 'Δp at design flow', unit: 'bar', min: 0.2, max: 5, step: 0.1, value: 2 },
        { id: 'q2', label: 'New flow', unit: 'L/min', min: 100, max: 5000, step: 10, value: 2200 },
      ],
      compute: (v) => {
        const dp = v.p1 * (v.q2 / v.q1) ** 2
        const kw = ((v.q2 / 60000) * dp * 1e5) / 1000
        return { value: dp, unit: 'bar', digits: 2, working: `${v.p1} × (${v.q2}/${v.q1})² = ${fx(dp, 2)} bar · hydraulic power ${fx(kw, 1)} kW` }
      },
    },
  ],
  quiz: [
    {
      q: 'At fixed heat, flow is reduced to half. The loop ΔT…',
      options: ['halves', 'doubles', 'stays the same', 'quadruples'],
      answer: 1,
      why: 'ΔT = Q/(ṁ·cp).',
    },
    {
      q: 'Flow rises by 20 %. Turbulent pressure drop rises by about…',
      options: ['20 %', '44 %', '73 %', '10 %'],
      answer: 1,
      why: '1.2² = 1.44.',
    },
    {
      q: 'Cold-plate R_th ∝ flow^−0.8. Plate flow is halved. R_th becomes…',
      options: ['0.57×', '1.74×', '2×', '4×'],
      answer: 1,
      why: '2^0.8 = 1.74.',
    },
    {
      q: 'Why does pumping power grow roughly with flow cubed?',
      options: ['Pumps are inefficient', 'Hydraulic power = V̇·Δp and Δp ∝ V̇²', 'Coolant gets thicker', 'It does not'],
      answer: 1,
      why: 'V̇ × V̇² = V̇³.',
    },
    {
      q: 'A row carries 950 kW with PG25 at ΔT 6.3 K. The flow is closest to…',
      options: ['230 L/min', '2,300 L/min', '23,000 L/min', '950 L/min'],
      answer: 1,
      why: '950 000 / (1020 × 3930 × 6.3) × 60 000 ≈ 2,260 L/min.',
    },
  ],
  challenge: {
    title: 'Design for a 10 K ΔT',
    brief: 'At 100 % IT load, set the loops so that row 2A runs a coolant ΔT between 9.5 and 10.5 K, while every CDU holds its setpoint and no GPU reaches the 75 °C warning level.',
    setup: [{ do: 'baseline' }],
    steps: [
      { label: 'IT load at 100 %', test: (c) => c.cp.itLoadPct === 100 },
      {
        label: 'Row 2A ΔT between 9.5 and 10.5 K',
        test: (c) => {
          const r = row(c, '2A')
          return c.cp.itLoadPct === 100 && !!r && r.tR - r.tS >= 9.5 && r.tR - r.tS <= 10.5
        },
      },
      {
        label: '…with setpoints held and GPUs below 75 °C',
        test: (c) => {
          const r = row(c, '2A')
          return c.cp.itLoadPct === 100 && !!r && r.tR - r.tS >= 9.5 && r.tR - r.tS <= 10.5 && allHeld(c) && gpuMax(c) < 75
        },
      },
    ],
    hint: 'Flow is proportional to pump speed. At the default 83 % the 2A ΔT is about 7.7 K. Flow scales with speed, so what speed gives 10 K? Run at 10× and let it settle (Rows tab).',
    debrief: 'Lower flow saved pump energy (∝ speed³) at the cost of warmer GPUs. That is the core DLC design trade-off.',
    solution: { phases: [{ acts: [{ do: 'baseline' }, { do: 'cooling', p: { pumpSpeedPct: 64 } }], runS: 600 }] },
  },
  assignment: {
    brief: 'A B300 GPU dissipates 1,100 W. At the reference plate flow its cold-plate resistance is 0.020 K/W and the mean coolant temperature at the plate is 35 °C. A partial blockage halves the plate flow; assume the mean coolant temperature stays 35 °C.',
    given: ['P = 1,100 W', 'R_ref = 0.020 K/W', 'R ∝ flow^−0.8', 'T_fluid = 35 °C'],
    ask: 'What is the new GPU case temperature?',
    unit: '°C',
    answer: 35 + 1100 * 0.02 * 2 ** 0.8,
    tol: 0.5,
    solution: ['R_new = 0.020 × 0.5^−0.8 = 0.020 × 1.741 = 0.0348 K/W.', 'T_case = 35 + 1,100 × 0.0348 = 73.3 °C (was 57 °C).', 'In reality the coolant leaving that plate also warms more, so it is slightly worse.'],
    reflect: 'At what blockage would this GPU reach the 85 °C throttle point? Try fault lab 3 (rack hose) and compare.',
  },
}

export const M8: Module = {
  id: 'm8',
  n: 8,
  title: 'Electrical infrastructure and power distribution',
  minutes: 40,
  objectives: [
    'Trace the 2N chain from utility to GPU and say what each element does.',
    'Calculate three-phase currents and losses.',
    'Describe the utility-failure sequence: UPS, generator start, ATS transfer, retransfer.',
    'Estimate battery ride-through time.',
  ],
  lesson: [
    {
      h: 'The chain',
      p: [
        'Utility medium voltage (here 11 kV) → transformer to low voltage (415 V) → LV switchboard (with the generator through an automatic transfer switch, ATS) → UPS with battery → output PDU → busway per row → rack PDU → server PSUs (AC→DC) → board VRMs → GPU.',
        'This hall has two complete chains, A and B (2N). Each server takes power from both through its PSUs.',
      ],
    },
    {
      h: 'Three-phase arithmetic',
      p: [
        'P = √3 · V_LL · I · PF, so I = P / (√3 · V_LL · PF). At 415 V and PF 0.98 each kW draws about 1.42 A per phase.',
        'Conductor loss = 3·I²·R and voltage drop ≈ √3·I·R: loss rises with the square of current, which is why higher voltages and shorter runs matter.',
      ],
    },
    {
      h: 'UPS, batteries, generators',
      p: [
        'A double-conversion UPS rectifies AC to DC (charging the battery) and inverts back to clean AC; the load never sees a mains interruption. Eco-mode passes mains through for higher efficiency and switches to the inverter on a disturbance.',
        'On utility loss: the battery carries the load instantly → after a confirmation delay the generator is started → once at voltage and frequency the ATS transfers → the UPS ramps its input onto the generator (walk-in). When the utility is stable again it retransfers. Codes such as NFPA 110 (Type 10) require emergency generators to pick up within 10 seconds.',
      ],
    },
    {
      h: 'Efficiency through the chain',
      p: [
        'Each stage loses a little: transformer (no-load + load losses), UPS (efficiency curve vs load), distribution (I²R), PSU (80 PLUS Titanium requires about 96 % at half load). Multiply them and several percent of the IT power becomes heat in the electrical rooms.',
        'UPS efficiency is worst at low load. In 2N each side runs below 50 %, so efficiency at part load matters.',
      ],
    },
    {
      h: 'Protection',
      p: [
        'Breakers trip on overcurrent with an inverse-time characteristic: small overloads take minutes, large ones seconds or less. Busways and PDUs are rated in amps; the 2N design must keep each side able to carry 100 % after the other fails.',
      ],
    },
  ],
  examples: [
    { title: 'A 10-second window', text: `The UPS battery only has to bridge the generator start (${PWR.genStartS} s here plus detection) and any failed-start retries, so many sites size batteries for minutes, not hours.` },
    { title: 'Why 2N sides run at half load', text: 'Lose side A and side B picks up everything instantly. If each side normally ran at 70 %, side B would jump to 140 % and trip. The fault lab’s UPS fault shows the doubled busway currents.' },
    { title: 'Losses are heat too', text: 'A 4 MW IT load with 4 % electrical losses puts 160 kW of heat into the electrical rooms, which must be cooled as well.' },
  ],
  demos: [
    {
      title: 'Utility A fails',
      text: 'Opens utility A. Watch UPS-A go to battery, generator A start, the ATS transfer and the UPS walk in. Open the Power tab to see the single-line diagram.',
      acts: [{ do: 'baseline' }, { do: 'fly', pos: [3.2, 3.6, 1.2], target: [8.6, 1.0, -4.2] }, { do: 'speed', x: 1 }, { do: 'elec', p: { utility: [false, true] } }],
      observe: ['Battery state of charge drops for about 12 s, then recharges.', 'Generator A fans spin and smoke appears.', 'Restore utility A in the Power tab and watch the retransfer after 30 s.'],
    },
    {
      title: 'Load and busway current',
      text: 'Raises IT load to 120 %. Busway currents rise; B300 racks pass 90 % of their rating.',
      acts: [{ do: 'baseline' }, { do: 'cooling', p: { itLoadPct: 120 } }, { do: 'dash', tab: 'rows' }],
      observe: ['Rows tab: busway A/B currents per row.', 'Rack power map: the hottest racks turn amber.'],
    },
  ],
  calcs: [
    {
      title: 'Three-phase current',
      formula: 'I = P / (√3 · V_LL · PF)',
      inputs: [
        { id: 'p', label: 'Power', unit: 'kW', min: 1, max: 5000, step: 1, value: 600 },
        { id: 'v', label: 'Line voltage', unit: 'V', min: 200, max: 11000, step: 5, value: 415 },
        { id: 'pf', label: 'Power factor', unit: '', min: 0.7, max: 1, step: 0.01, value: 0.98 },
      ],
      compute: (v) => {
        const i = amps3ph(v.p, v.v, v.pf)
        return { value: i, unit: 'A', digits: 0, working: `${v.p * 1000} / (1.732 × ${v.v} × ${v.pf}) = ${fx(i, 0)} A per phase` }
      },
    },
    {
      title: 'Battery ride-through',
      formula: 't = E_usable · η_inverter / P_load',
      inputs: [
        { id: 'e', label: 'Usable battery energy', unit: 'kWh', min: 10, max: 5000, step: 10, value: 500 },
        { id: 'p', label: 'UPS output', unit: 'kW', min: 10, max: 5000, step: 10, value: 1950 },
        { id: 'eta', label: 'Inverter efficiency', unit: '%', min: 85, max: 99, step: 0.5, value: 96 },
      ],
      compute: (v) => {
        const min = ((v.e * (v.eta / 100)) / v.p) * 60
        return { value: min, unit: 'min', digits: 1, working: `${v.e} kWh × ${v.eta / 100} / ${v.p} kW × 60 = ${fx(min, 1)} min` }
      },
      note: 'Real batteries deliver less at high discharge rates and end of life; use the vendor’s runtime tables.',
    },
  ],
  quiz: [
    {
      q: 'The current drawn by 600 kW at 415 V three-phase, PF 0.98 is about…',
      options: ['85 A', '852 A', '1,446 A', '1.4 A'],
      answer: 1,
      why: '600 000 / (1.732 × 415 × 0.98) ≈ 852 A.',
    },
    {
      q: 'During a utility outage, what carries the IT load before the generator is online?',
      options: ['The transformer', 'The UPS battery', 'The busway', 'Nothing; the IT load drops'],
      answer: 1,
      why: 'The UPS inverter runs from its battery until the generator is up and the ATS transfers.',
    },
    {
      q: 'In a 2N system in normal operation, each side should be loaded to at most about…',
      options: ['25 %', '50 %', '80 %', '100 %'],
      answer: 1,
      why: 'Each side must absorb the other’s load on failure.',
    },
    {
      q: 'Conductor losses scale with…',
      options: ['I', 'I²', '√I', 'They are constant'],
      answer: 1,
      why: 'P_loss = I²R per conductor.',
    },
    {
      q: 'What does an ATS do?',
      options: ['Converts AC to DC', 'Switches the LV board between utility and generator', 'Measures PUE', 'Cools the transformer'],
      answer: 1,
      why: 'Automatic transfer switch: chooses the source feeding the board.',
    },
  ],
  challenge: {
    title: 'Ride through a utility failure',
    brief: 'Open utility A (Power tab). Keep every row on two feeds with no GPU power-capped or lost while side A runs on its generator.',
    setup: [{ do: 'baseline' }],
    steps: [
      { label: 'Utility A open', test: (c) => !c.ep.utility[0] },
      { label: 'Side A running on generator', test: (c) => !c.ep.utility[0] && c.snap.power.sides[0].source === 'gen' },
      { label: 'All rows on 2 feeds, no GPU capped or off', test: (c) => !c.ep.utility[0] && c.snap.power.sides[0].source === 'gen' && Object.values(c.snap.power.supply).every((s) => s.feeds === 2) && noCapped(c) },
    ],
    hint: 'Power tab → Utility A. Run at 1× and watch the sequence: about 2 s detection, 10 s generator start.',
    debrief: 'Nothing downstream noticed: the UPS hid the outage. Now try it with “generator fails to start” and see how long the battery lasts.',
    solution: { phases: [{ acts: [{ do: 'baseline' }, { do: 'elec', p: { utility: [false, true] } }], runS: 40 }] },
  },
  assignment: {
    brief: 'A row busway carries 600 kW of IT load at 415 V three-phase with PF 0.98.',
    given: ['P = 600 kW', 'V_LL = 415 V', 'PF = 0.98'],
    ask: 'What is the current per phase?',
    unit: 'A',
    answer: amps3ph(600, 415, 0.98),
    tol: 5,
    solution: ['I = P / (√3 · V · PF) = 600 000 / (1.732 × 415 × 0.98) = 852 A.', 'If side A fails, side B’s busway carries the whole row: 1,704 A. That is above a 1,600 A rating, so this row would need larger busways for true 2N.'],
    reflect: 'Look at the busway currents in the simulator with all servers at 100 %. Does this hall pass the single-side test?',
  },
}

export const M9: Module = {
  id: 'm9',
  n: 9,
  title: 'Data centre networking and GPU interconnects',
  minutes: 35,
  objectives: [
    'Distinguish scale-up (NVLink) from scale-out (InfiniBand/Ethernet) networks.',
    'Describe frontend, compute and management networks.',
    'Estimate ring all-reduce time.',
    'Explain why one switch failure can stall a whole training job.',
  ],
  lesson: [
    {
      h: 'Three networks',
      p: [
        'Compute (backend) fabric: one high-speed NIC per GPU (ConnectX-7 at 400 Gb/s on B200 systems, ConnectX-8 at 800 Gb/s on B300 systems) carrying gradient and activation traffic between servers, over InfiniBand or Ethernet.',
        'Frontend: storage, data loading, user access (here, the ToR switch in each rack). Out-of-band management: BMCs, PDUs, CDUs; slow but independent.',
      ],
    },
    {
      h: 'Scale-up vs scale-out',
      p: [
        'Inside a server, NVLink + NVSwitch connect all 8 GPUs at 1.8 TB/s per GPU. Between servers, each GPU has 50–100 GB/s through its NIC: 18–36 times less.',
        'So model parallelism that needs constant communication (tensor parallel) stays inside the NVLink domain; data parallelism crosses the fabric.',
      ],
    },
    {
      h: 'Topology',
      p: [
        'Leaf-spine (folded Clos / fat-tree): servers connect to leaf switches, leaves to spines. Non-blocking when leaf uplink bandwidth equals downlink bandwidth.',
        'Rail-optimised: GPU n of every server connects to leaf n, so collectives between same-numbered GPUs need only one hop. That is how the network racks at each row end are organised.',
      ],
    },
    {
      h: 'Collectives and synchronous training',
      p: [
        'Data-parallel training ends each step with an all-reduce of gradients. Ring all-reduce time ≈ 2·(N−1)/N · S / B, where S is the data size and B the per-GPU bandwidth.',
        'Every GPU waits for the slowest. One failed link, switch, GPU or server stops the whole job until it is replaced or excluded and the job restarts from a checkpoint.',
      ],
    },
    {
      h: 'Physical layer',
      p: ['800G links use optical transceivers that each draw watts and fail more often than copper. Fibre trays, patching discipline and spares are part of reliability engineering.'],
    },
  ],
  examples: [
    {
      title: 'Interruptions at scale',
      text: 'Meta reported 466 job interruptions in a 54-day period while pre-training Llama 3 on 16,384 H100 GPUs, about 78 % of the unexpected ones attributed to hardware (The Llama 3 Herd of Models, 2024). Fast detection and restart matter as much as reliability.',
    },
    { title: 'Network failures move megawatts', text: 'When a large synchronous job stalls, all its GPUs drop to idle power at once, and jump back on restart. Meta also noted data-centre power swings of tens of megawatts from such synchronised behaviour. Fault lab 9 reproduces it.' },
    { title: 'Bits vs bytes', text: '800 Gb/s = 100 GB/s. Always check which unit a datasheet uses.' },
  ],
  demos: [
    {
      title: 'Network racks and fibre',
      text: 'Flies to the row-end network racks that hold the compute-fabric leaf switches. Click them and the overhead fibre tray.',
      acts: [{ do: 'baseline' }, { do: 'fly', pos: [4.4, 2.6, -0.2], target: [2.7, 1.1, -4.2] }, { do: 'inspect', key: 'network-rack', ctx: 'NET-P1A' }],
      observe: ['One network rack per row.', 'Fibre trays route NIC cables overhead.'],
    },
    {
      title: 'A leaf switch fails',
      text: 'Fails the compute-fabric leaf for row 1A. Watch pod 1’s job stall, GPU utilisation and IT power collapse, and the CDUs react to the load drop.',
      acts: [{ do: 'baseline' }, { do: 'dash', tab: 'overview' }, { do: 'speed', x: 10 }, { do: 'faults', p: { switchDown: ['leaf:1A'] } }],
      observe: ['GPU utilisation drops to about 50 % (one pod).', 'Power chart: a step down of about 0.9 MW.', 'Clear the switch in the Fault lab and watch the restart.'],
    },
  ],
  calcs: [
    {
      title: 'Ring all-reduce time',
      formula: 't ≈ 2·(N−1)/N · S / B',
      inputs: [
        { id: 's', label: 'Data size S', unit: 'GB', min: 0.1, max: 200, step: 0.1, value: 10 },
        { id: 'n', label: 'GPUs N', unit: '', min: 2, max: 32768, step: 1, value: 64 },
        { id: 'b', label: 'Per-GPU bandwidth B', unit: 'GB/s', min: 1, max: 1800, step: 1, value: 50 },
      ],
      compute: (v) => {
        const t = ((2 * (v.n - 1)) / v.n) * (v.s / v.b)
        return { value: t, unit: 's', digits: 3, working: `2 × ${v.n - 1}/${v.n} × ${v.s} / ${v.b} = ${fx(t, 3)} s` }
      },
      note: '50 GB/s ≈ one 400 Gb/s NIC; 1,800 GB/s is NVLink within a server. Ignores latency and overlap with compute.',
    },
  ],
  quiz: [
    {
      q: 'Which link is fastest per GPU?',
      options: ['ConnectX-8 NIC (800 Gb/s)', 'NVLink 5 (1.8 TB/s)', 'PCIe Gen 6 (256 GB/s)', 'Management Ethernet'],
      answer: 1,
      why: 'NVLink 1.8 TB/s ≫ PCIe 256 GB/s ≫ 800 Gb/s (100 GB/s).',
    },
    {
      q: 'In a rail-optimised fabric, GPU 3 of every server connects to…',
      options: ['A random leaf', 'The same leaf (rail 3)', 'The spine directly', 'The management switch'],
      answer: 1,
      why: 'Same-numbered GPUs share a leaf, minimising hops for collectives.',
    },
    {
      q: 'Why can one leaf-switch failure idle thousands of GPUs?',
      options: ['Switches power the GPUs', 'Synchronous training waits for every rank in each collective', 'It cuts the coolant flow', 'It trips the UPS'],
      answer: 1,
      why: 'All ranks must finish the all-reduce; missing links stall everyone.',
    },
    {
      q: '800 Gb/s is…',
      options: ['800 GB/s', '100 GB/s', '8 GB/s', '6.4 TB/s'],
      answer: 1,
      why: '8 bits per byte.',
    },
    {
      q: 'Ring all-reduce time grows mainly with…',
      options: ['The number of GPUs, linearly', 'Data size ÷ per-GPU bandwidth (almost independent of N for large N)', 'The rack power', 'Nothing'],
      answer: 1,
      why: '2(N−1)/N → 2 for large N, so t ≈ 2S/B.',
    },
  ],
  challenge: {
    title: 'Stall and recover a job',
    brief: 'Using the Fault lab, fail the compute-fabric leaf of row 2B, confirm pod 2’s job stalls, then replace the switch and get the job running again.',
    setup: [{ do: 'baseline' }],
    steps: [
      { label: 'Leaf switch of row 2B down', test: (c) => c.f.switchDown.includes('leaf:2B') },
      { label: 'Pod 2 job stalled', test: (c) => c.snap.jobs.find((j) => j.pod === 2)?.state === 'stalled' },
      { label: 'Switch replaced', test: (c) => !c.f.switchDown.includes('leaf:2B') },
      { label: 'Pod 2 job running again', test: (c) => !c.f.switchDown.includes('leaf:2B') && c.snap.jobs.find((j) => j.pod === 2)?.state === 'running' },
    ],
    hint: 'Fault lab → 9 Network switch failure → Compute-fabric leaf → row 2B. The restart takes 30 s of simulated time.',
    debrief: 'During the stall the CDU valves closed and the UPS load fell; on restart both stepped back up. Infrastructure must handle these swings.',
    solution: {
      phases: [
        { acts: [{ do: 'baseline' }, { do: 'faults', p: { switchDown: ['leaf:2B'] } }], runS: 5 },
        { acts: [{ do: 'faults', p: { switchDown: [] } }], runS: 40 },
      ],
    },
  },
  assignment: {
    brief: 'A data-parallel job all-reduces 10 GB of gradients across 64 GPUs each step, using a ring over a fabric giving 50 GB/s per GPU.',
    given: ['S = 10 GB', 'N = 64', 'B = 50 GB/s'],
    ask: 'How long does the all-reduce take (ignore latency)?',
    unit: 's',
    answer: ((2 * 63) / 64) * (10 / 50),
    tol: 0.01,
    solution: ['t = 2 × (N−1)/N × S/B = 2 × 63/64 × 10/50 = 0.394 s.', 'With 800 Gb/s NICs (100 GB/s) it halves to 0.197 s.'],
    reflect: 'If one compute step takes 1 s, what fraction of time is communication? How do frameworks hide it?',
  },
}

export const M10: Module = {
  id: 'm10',
  n: 10,
  title: 'Thermal management and monitoring',
  minutes: 30,
  objectives: [
    'List the key sensors of a liquid-cooled hall and what each tells you.',
    'Use thermal time constants to reason about transients.',
    'Explain throttling and protective shutdown.',
    'Apply alarm-management principles: priorities, on-delays, acknowledgement.',
  ],
  lesson: [
    {
      h: 'What to measure',
      p: [
        'Per GPU: temperature, power, clocks and throttle reasons (NVIDIA DCGM / nvidia-smi; server BMC via Redfish). Per CDU: supply/return temperatures, flow, pump speeds and currents, differential pressures, valve position, tank level, leak sensors. Facility: water temperatures, plant capacity, outdoor conditions, and every power meter.',
        'Trends beat snapshots: a slowly rising approach temperature or strainer Δp predicts a failure weeks ahead.',
      ],
    },
    {
      h: 'Thermal mass and time constants',
      p: [
        'A lumped node heats as C·dT/dt = Q_in − Q_out. With a resistance R to its coolant, it settles with time constant τ = R·C. A GPU package (~600 J/K, 0.02 K/W in this model) has τ ≈ 12 s. A 400 L loop is far slower.',
        'If heat removal stops completely, the loop warms at dT/dt = P / (m·cp). That rate tells you how long you have before limits are reached.',
      ],
    },
    {
      h: 'Throttling and shutdown',
      p: [
        'GPUs protect themselves: above a throttle temperature they cut clocks and power; above a shutdown temperature they power off. Throttling costs throughput silently, so monitor clocks as well as temperatures.',
      ],
    },
    {
      h: 'Alarms that help, not hinder',
      p: [
        'ISA-18.2 / IEC 62682 alarm management: every alarm needs a defined response; priorities (warning vs critical) reflect urgency; on-delays and deadbands stop chattering; acknowledgement records that a person has seen it. EEMUA 191 guidance targets on the order of one alarm per ten minutes per operator in normal operation.',
        'Alarm floods during a big event hide the root cause. Good design groups related alarms (as this dashboard does per row and server type).',
      ],
    },
  ],
  examples: [
    { title: 'Leading indicators', text: 'A CDU whose FWS valve creeps from 60 % to 95 % open over months, at the same load, has a fouling heat exchanger or warmer facility water. Fix it before the valve saturates.' },
    { title: 'The silent failure', text: 'One throttled GPU in a synchronous job slows every GPU in it. Fleet tools flag GPUs whose temperature-for-power drifts from their peers.' },
    { title: 'How long do you have?', text: 'A 400 L PG25 loop absorbing 1 MW with no heat removal warms by about 0.6 K per second: from 36 °C to 60 °C in under a minute.' },
  ],
  demos: [
    {
      title: 'Watch a CDU lose its heat exchanger',
      text: 'Fails the FWS valve of CDU-P1B closed. Watch the loop heat up, GPUs throttle and the alarms escalate.',
      acts: [{ do: 'baseline' }, { do: 'dash', tab: 'alarms' }, { do: 'speed', x: 10 }, { do: 'faults', p: { cdu: { '1B': 'valve' } } }],
      observe: ['Alarm order: valve fault → setpoint → GPU temperature warning → critical.', 'Acknowledge alarms; cleared ones stay until acknowledged.', 'Recover with the Fault lab.'],
    },
    {
      title: 'Tune the thresholds',
      text: 'Lowers the GPU warning threshold to 52 °C so normal running is “too hot”. See how threshold choice drives the alarm load.',
      acts: [{ do: 'baseline' }, { do: 'alarmCfg', p: { gpuWarnC: 52 } }, { do: 'dash', tab: 'alarms' }],
      observe: ['GPU warnings appear for the B300 rows after the 2 s on-delay.', 'Reset thresholds in the Alarms tab.'],
    },
  ],
  calcs: [
    {
      title: 'Time constant and heat-up rate',
      formula: 'τ = R·C · dT/dt = P / (m·cp)',
      inputs: [
        { id: 'p', label: 'Heat input', unit: 'kW', min: 0.1, max: 5000, step: 0.1, value: 1000 },
        { id: 'l', label: 'Coolant volume', unit: 'L', min: 1, max: 5000, step: 1, value: 400 },
        { id: 'rho', label: 'Density', unit: 'kg/m³', min: 900, max: 1100, step: 5, value: PG.rho },
        { id: 'cp', label: 'cp', unit: 'J/(kg·K)', min: 3000, max: 4300, step: 10, value: PG.cp },
      ],
      compute: (v) => {
        const m = (v.l / 1000) * v.rho
        const r = (v.p * 1000) / (m * v.cp)
        return { value: r, unit: 'K/s', digits: 3, working: `${v.p * 1000} W / (${fx(m, 0)} kg × ${v.cp}) = ${fx(r, 3)} K/s → ${fx(60 * r, 1)} K per minute` }
      },
    },
  ],
  quiz: [
    {
      q: 'A GPU node has C = 600 J/K and R = 0.02 K/W. Its thermal time constant is…',
      options: ['0.03 s', '12 s', '30 s', '600 s'],
      answer: 1,
      why: 'τ = R·C = 0.02 × 600 = 12 s.',
    },
    {
      q: 'Why do alarms have an on-delay?',
      options: ['To save power', 'To avoid chattering alarms from brief transients', 'Regulations forbid instant alarms', 'To let the GPU cool'],
      answer: 1,
      why: 'A condition must persist before it is annunciated; this cuts nuisance alarms.',
    },
    {
      q: 'Which reading best gives early warning of heat-exchanger fouling?',
      options: ['GPU utilisation', 'FWS valve position and approach temperature trend at constant load', 'Rack door state', 'UPS battery SOC'],
      answer: 1,
      why: 'Fouling lowers UA; the controller compensates by opening the valve until it saturates.',
    },
    {
      q: 'GPU clocks are throttled but no temperature alarm is configured below the throttle point. What is lost?',
      options: ['Nothing', 'Throughput, silently', 'Coolant', 'Network links'],
      answer: 1,
      why: 'Throttling protects the GPU but reduces performance without obvious symptoms.',
    },
    {
      q: 'In alarm management, acknowledging an alarm means…',
      options: ['The fault is fixed', 'An operator has seen it', 'It is deleted', 'Its threshold is raised'],
      answer: 1,
      why: 'Acknowledged alarms stay active until the condition clears.',
    },
  ],
  challenge: {
    title: 'Configure and handle an alarm',
    brief: 'Set the GPU warning threshold between 55 and 70 °C, create operating conditions that raise a GPU temperature warning (but not critical), then acknowledge it.',
    setup: [{ do: 'baseline' }],
    steps: [
      { label: 'GPU warning threshold set between 55 and 70 °C', test: (c) => c.alarmCfg.gpuWarnC >= 55 && c.alarmCfg.gpuWarnC <= 70 },
      { label: 'A GPU temperature WARNING is active', test: (c) => liveAlarms(c).some((a) => a.id.startsWith('gpu-temp') && a.severity === 'warning') },
      { label: 'You acknowledged it', test: (c) => liveAlarms(c).some((a) => a.id.startsWith('gpu-temp') && a.severity === 'warning' && a.ackT !== null) },
    ],
    hint: 'Dashboard → Alarms → Thresholds. Then raise the TCS supply setpoint a few degrees (Cooling tab) and wait for the on-delay. Ack in the Alarms tab or the banner.',
    debrief: 'You chose a threshold, provoked it deliberately and handled it. In operations each alarm also needs a documented response procedure.',
    solution: {
      phases: [
        { acts: [{ do: 'baseline' }, { do: 'alarmCfg', p: { gpuWarnC: 56 } }, { do: 'cooling', p: { tcsSupplySetC: 34 } }], runS: 400 },
        { acts: [{ do: 'ackAll' }], runS: 1 },
      ],
    },
  },
  assignment: {
    brief: 'A CDU’s FWS valve fails closed. Its TCS loop holds 400 L of PG25 and its servers keep putting 1,000 kW into the coolant.',
    given: ['V = 400 L', `PG25: ρ = ${PG.rho} kg/m³, cp = ${PG.cp} J/(kg·K)`, 'P = 1,000 kW, no heat removal'],
    ask: 'At what rate does the coolant temperature rise?',
    unit: 'K/s',
    answer: 1e6 / (0.4 * PG.rho * PG.cp),
    tol: 0.02,
    solution: [`m = 0.4 m³ × ${PG.rho} = ${fx(0.4 * PG.rho, 0)} kg.`, `dT/dt = 1 000 000 / (${fx(0.4 * PG.rho, 0)} × ${PG.cp}) = ${fx(1e6 / (0.4 * PG.rho * PG.cp), 3)} K/s ≈ 37 K per minute.`, 'The GPUs see it even faster, because their own nodes rise on top of the coolant.'],
    reflect: 'How quickly must the alarm, the operator and any automatic action respond? What automatic action would you design?',
  },
}

export const M11: Module = {
  id: 'm11',
  n: 11,
  title: 'Redundancy, reliability and failure management',
  minutes: 35,
  objectives: [
    'Compare N+1, 2N and distributed redundancy.',
    'Calculate availability for series and parallel systems, and its limits.',
    'Distinguish concurrent maintainability from fault tolerance.',
    'Run a structured diagnosis using the fault lab.',
  ],
  lesson: [
    {
      h: 'Redundancy patterns',
      p: [
        'N+1: one spare unit (pumps, chillers, UPS modules). 2N: two complete independent systems. Distributed redundant (e.g. 4 systems carrying 3 systems’ load): better utilisation than 2N but more complex failure analysis.',
        'Redundancy only counts if the spare can actually take over: same capacity, separate power, tested failover. A spare fed from the same breaker is not redundant.',
      ],
    },
    {
      h: 'Availability arithmetic',
      p: [
        'A = MTBF / (MTBF + MTTR). In series (all needed) availabilities multiply: A = A₁·A₂. In parallel (either works) unavailabilities multiply: U = U₁·U₂.',
        'Two independent 99.9 % paths in parallel give 99.9999 %. But real systems share common modes (one fire, one software bug, one operator error), so the arithmetic is an upper bound.',
      ],
    },
    {
      h: 'Maintainable vs fault tolerant',
      p: [
        'Concurrently maintainable (Uptime Tier III): any component can be taken out for planned work without shutting down the load. Fault tolerant (Tier IV): the load survives any single unplanned failure, including during maintenance of a path.',
        'Many failures happen during maintenance: the system is already degraded when the second event arrives.',
      ],
    },
    {
      h: 'Cascades',
      p: [
        'Failures propagate across systems: a leak drains a loop → the CDU stops its pumps → GPUs shut down → the job stalls → power drops pod-wide. A UPS failure moves load to the other side → B300 servers cap → job slows. The fault lab shows these couplings.',
        'FMEA (failure modes and effects analysis) lists every failure mode, its effect and its detection, and drives design changes and procedures.',
      ],
    },
    {
      h: 'Operating for reliability',
      p: [
        'Method statements and procedures (MOPs for planned work, EOPs for emergencies), integrated systems testing before go-live, regular failover tests under load, spare parts, and blameless post-incident reviews that fix root causes.',
      ],
    },
  ],
  examples: [
    { title: 'Common mode beats arithmetic', text: 'A whole-building fire (OVHcloud, 2021) defeats every in-building redundancy. Geographic redundancy and off-site backups address that common mode.' },
    { title: 'Hardware fails at scale', text: 'At 16,000-GPU scale, Meta saw a job interruption every few hours during Llama 3 pre-training. The response was automation: fast detection, node exclusion, and frequent checkpoints.' },
    { title: 'Redundancy can be consumed silently', text: 'A tripped standby pump, a battery string out of service, a PSU failed: each leaves the system running but one fault from an outage. Alarm on “redundancy lost”, not just on “down”.' },
  ],
  demos: [
    {
      title: 'Lose a UPS',
      text: 'Fails UPS-A’s output. Side B carries all IT load; B300 servers on one feed cap their GPUs; CDU pumps fail over to the side-B pumps.',
      acts: [{ do: 'baseline' }, { do: 'dash', tab: 'overview' }, { do: 'speed', x: 10 }, { do: 'elec', p: { upsOutputFail: [true, false] } }],
      observe: ['Power tab: side B busways near double current.', 'Alarms: UPS-A output lost, rows on one feed, B300 GPUs capped, pump failover.', 'Recover all in the Fault lab.'],
    },
    {
      title: 'A cascade',
      text: 'Starts a 20 L/min leak in rack A03 of pod 1. Watch the chain: leak rope → tank low → low-low trip → pumps stop → GPUs shut down → pod 1 job stalls.',
      acts: [{ do: 'baseline' }, { do: 'speed', x: 60 }, { do: 'cooling', p: { leakRackId: 'P1-A03', leakLpm: 20 } }, { do: 'dash', tab: 'alarms' }],
      observe: ['Event log shows the sequence with timestamps.', 'Which alarm would you act on first?'],
    },
  ],
  calcs: [
    {
      title: 'Availability',
      formula: 'A = MTBF/(MTBF+MTTR) · parallel: 1 − (1−A)ⁿ',
      inputs: [
        { id: 'mtbf', label: 'MTBF', unit: 'h', min: 100, max: 1000000, step: 100, value: 50000 },
        { id: 'mttr', label: 'MTTR', unit: 'h', min: 0.5, max: 500, step: 0.5, value: 8 },
        { id: 'n', label: 'Parallel paths', unit: '', min: 1, max: 4, step: 1, value: 2 },
      ],
      compute: (v) => {
        const a = v.mtbf / (v.mtbf + v.mttr)
        const ap = 1 - (1 - a) ** v.n
        const down = (1 - ap) * 525960
        return { value: down, unit: 'min/year', digits: 3, working: `A = ${fx(a * 100, 4)} %; ${v.n} in parallel: ${fx(ap * 100, 6)} % → ${fx(down, 3)} min/year (independent failures assumed)` }
      },
    },
  ],
  quiz: [
    {
      q: 'Two independent paths each 99 % available, either sufficient. Combined availability?',
      options: ['98 %', '99 %', '99.99 %', '100 %'],
      answer: 2,
      why: 'Unavailability 0.01 × 0.01 = 0.0001 → 99.99 %.',
    },
    {
      q: 'Two components each 99 % available, both required (series). Combined?',
      options: ['98.01 %', '99 %', '99.99 %', '49.5 %'],
      answer: 0,
      why: '0.99 × 0.99 = 0.9801.',
    },
    {
      q: 'Concurrently maintainable means…',
      options: ['It never fails', 'Any component can be maintained without shutting down the load', 'Maintenance happens at night', 'Two UPSs in series'],
      answer: 1,
      why: 'That is the Uptime Tier III definition; fault tolerance (Tier IV) is stronger.',
    },
    {
      q: 'Why is the parallel-availability formula an upper bound?',
      options: ['It ignores repair', 'It assumes independent failures; real systems share common modes', 'It uses the wrong MTBF', 'It is exact'],
      answer: 1,
      why: 'Shared causes (fire, software, human error) defeat both paths together.',
    },
    {
      q: 'Standby pump B tripped last week and was never repaired. The system is…',
      options: ['Fully redundant', 'Running at N, one failure from losing the loop', 'At 2N', 'Unaffected'],
      answer: 1,
      why: 'Lost redundancy must be alarmed and repaired promptly.',
    },
  ],
  challenge: {
    title: 'Survive a UPS loss at maximum load',
    brief: 'Fail UPS-A’s output (Fault lab → 7). Then find the highest IT load (at least 90 %) at which no GPU is power-capped or lost and UPS-B stays within its rating.',
    setup: [{ do: 'baseline' }],
    steps: [
      { label: 'UPS-A output failed', test: (c) => c.ep.upsOutputFail[0] },
      { label: 'IT load ≥ 90 %', test: (c) => c.ep.upsOutputFail[0] && c.cp.itLoadPct >= 90 },
      { label: 'No GPU capped or lost, UPS-B ≤ 100 %', test: (c) => c.ep.upsOutputFail[0] && c.cp.itLoadPct >= 90 && noCapped(c) && c.snap.power.sides[1].upsLoadFrac <= 1 },
    ],
    hint: 'On one feed, a B300 server has two 6.6 kW PSUs. At what load per GPU does it stop needing a cap? The IT load slider is in the Cooling tab.',
    debrief: 'Electrical 2N protected the supply, but server-level PSU redundancy (2+2) limited performance on one feed. Redundancy must be designed end to end.',
    solution: { phases: [{ acts: [{ do: 'baseline' }, { do: 'elec', p: { upsOutputFail: [true, false] } }, { do: 'cooling', p: { itLoadPct: 90 } }], runS: 60 }] },
  },
  assignment: {
    brief: 'A load is fed by two independent power paths. Each path alone is 99.9 % available, and either can carry the load.',
    given: ['A₁ = A₂ = 0.999', 'Independent failures', 'One year = 525,960 minutes'],
    ask: 'What is the expected downtime per year?',
    unit: 'min',
    answer: 525960 * 0.001 * 0.001,
    tol: 0.05,
    solution: ['U = (1 − 0.999)² = 10⁻⁶.', 'Downtime = 525,960 × 10⁻⁶ = 0.53 minutes per year.', 'Common-mode failures will dominate in reality.'],
    reflect: 'Name two common-mode failures that would defeat both paths in this hall, and one design change for each.',
  },
}

export const M12: Module = {
  id: 'm12',
  n: 12,
  title: 'Complete AI data centre design project',
  minutes: 45,
  objectives: [
    'Follow a design flow from workload to site.',
    'Check designs against rack, row and facility budgets.',
    'Trade energy, temperature margin and redundancy.',
    'Plan verification: commissioning levels and integrated testing.',
  ],
  lesson: [
    {
      h: 'Design flow',
      p: [
        'Workload → GPU count and type → servers → racks (power, flow, weight) → rows and CDUs → electrical capacity and redundancy → heat rejection for the design hot day → network topology → space and phasing.',
        'Each step consumes a budget and creates a requirement for the next. Write down every assumption and its source, and mark which values are datasheet, which are vendor-reported, and which are assumptions (as this simulator does).',
      ],
    },
    {
      h: 'Rack vs facility capacity',
      p: [
        'Rack level: manifold and QD flow ratings, rack PDU and circuit ratings, weight. Facility level: CDU capacity per row, UPS and generator capacity per side, plant heat rejection at the design hot day, utility supply.',
        'A rack can be within its own limits while the row’s CDU or the side’s UPS is not. Check both (the dashboard’s rack configurator shows them side by side).',
      ],
    },
    {
      h: 'Trade-offs',
      p: [
        'Warmer water: fewer chiller hours and lower PUE, but less GPU margin. Higher ΔT: less pump energy, warmer GPUs. More redundancy: higher cost and lower utilisation, but fewer outages. Higher density: less space and cabling, but harder cooling and heavier racks.',
      ],
    },
    {
      h: 'Verification',
      p: [
        'Commissioning is usually staged in levels: L1 factory tests, L2 delivery and installation checks, L3 start-up, L4 functional tests of each system, L5 integrated systems testing (IST), where whole-site failures (utility loss, pump trips) are exercised under load banks before IT arrives.',
        'The fault lab is a rehearsal of L5: every fault scenario there is a test you would run before go-live.',
      ],
    },
  ],
  examples: [
    { title: 'Design hot day', text: 'Heat rejection is sized for an extreme outdoor temperature, not the average. The module challenge puts this hall in a 35 °C day with a chiller down.' },
    { title: 'Phasing', text: 'Sites are often built in phases. Electrical and cooling backbones are sized for the final load, while IT rows are added as demand grows.' },
    { title: 'Your design report', text: 'The 📐 Design project (top bar) applies all of this to a full mixed B200/B300 facility: design it, simulate it, build it in the 3D hall and export an engineering report.' },
  ],
  demos: [
    {
      title: 'Compare rack builds',
      text: 'Opens the rack configurator. Compare three builds against rack limits (manifold flow, rack rating) and facility limits (CDU load for a row of eight).',
      acts: [{ do: 'baseline' }, { do: 'dash', tab: 'racks' }],
      observe: ['A build can pass rack checks yet overload the CDU when repeated across a row.'],
    },
    {
      title: 'A hot day with a chiller down',
      text: 'Sets 35 °C outdoor air, fails one trim chiller and raises IT load to 110 %. Watch the facility water drift up and the CDU setpoints get lost.',
      acts: [{ do: 'baseline' }, { do: 'speed', x: 60 }, { do: 'cooling', p: { ambientC: 35, itLoadPct: 110 } }, { do: 'faults', p: { chillersFailed: 1 } }, { do: 'dash', tab: 'overview' }],
      observe: ['Cooling tab → Heat rejection plant: dry coolers at their limit.', 'Which setpoints would you change? That is the challenge.'],
    },
  ],
  calcs: [
    {
      title: 'Capacity plan',
      formula: 'racks = ⌊ IT capacity × (1 − headroom) ÷ rack power ⌋',
      inputs: [
        { id: 'it', label: 'IT capacity', unit: 'kW', min: 100, max: 100000, step: 100, value: 4000 },
        { id: 'r', label: 'Rack power', unit: 'kW', min: 10, max: 300, step: 1, value: 120 },
        { id: 'h', label: 'Headroom', unit: '%', min: 0, max: 50, step: 1, value: 10 },
        { id: 'g', label: 'GPUs per rack', unit: '', min: 1, max: 144, step: 1, value: 64 },
      ],
      compute: (v) => {
        const n = Math.floor((v.it * (1 - v.h / 100)) / v.r)
        return { value: n, unit: 'racks', digits: 0, working: `⌊${v.it} × ${1 - v.h / 100} / ${v.r}⌋ = ${n} racks → ${n * v.g} GPUs, ${fx(n * v.r, 0)} kW` }
      },
    },
  ],
  quiz: [
    {
      q: 'A rack is within its own power and flow ratings. Can the design still fail?',
      options: ['No', 'Yes: the row CDU, busway, UPS or plant can be over capacity', 'Only if the rack door is open', 'Only during maintenance'],
      answer: 1,
      why: 'Rack and facility capacities are separate checks.',
    },
    {
      q: 'Heat-rejection plant should be sized for…',
      options: ['The average annual temperature', 'The design hot day, with redundancy', 'The coldest day', 'Night-time only'],
      answer: 1,
      why: 'Capacity must hold on extreme days, ideally with a unit out of service.',
    },
    {
      q: 'Raising the TCS setpoint from 30 to 36 °C mainly…',
      options: ['Raises GPU temperatures and lets the plant run with warmer facility water', 'Lowers GPU temperatures', 'Has no effect', 'Trips the UPS'],
      answer: 0,
      why: 'Every GPU runs warmer by about the same amount, but the CDU can hold setpoint with warmer water.',
    },
    {
      q: 'Integrated systems testing (Level 5 commissioning) is…',
      options: ['Testing a single pump at the factory', 'Exercising the whole site’s failure responses together under load', 'Software unit tests', 'Painting the racks'],
      answer: 1,
      why: 'IST tests the interactions, like the fault lab’s cascades.',
    },
    {
      q: '4 MW IT, 10 % headroom, 120 kW racks. How many racks?',
      options: ['33', '30', '36', '40'],
      answer: 1,
      why: '⌊4000 × 0.9 / 120⌋ = 30.',
    },
  ],
  challenge: {
    title: 'Hot-day resilience',
    brief: `It is 35 °C outside, one of the ${DEFAULT_COOLING.chillers} trim chillers has failed, and the business needs 110 % IT load. Re-tune the plant so that, after at least 20 simulated minutes, the plant and every CDU hold their setpoints, no GPU reaches the warning level, and no critical alarm is active.`,
    setup: [{ do: 'baseline' }, { do: 'cooling', p: { ambientC: 35, itLoadPct: 110 } }, { do: 'faults', p: { chillersFailed: 1 } }],
    steps: [
      { label: 'Scenario: 110 % load, 35 °C outdoor, a chiller failed', test: (c) => c.cp.itLoadPct >= 110 && c.cp.ambientC >= 35 && c.f.chillersFailed >= 1 },
      {
        label: 'Every CDU holds its setpoint',
        test: (c) => c.cp.itLoadPct >= 110 && c.cp.ambientC >= 35 && c.f.chillersFailed >= 1 && allHeld(c),
      },
      {
        label: '…with GPUs below the warning level and no critical alarms',
        test: (c) => c.cp.itLoadPct >= 110 && c.cp.ambientC >= 35 && c.f.chillersFailed >= 1 && allHeld(c) && gpuMax(c) < c.alarmCfg.gpuWarnC && noCritical(c),
      },
      {
        label: '…sustained: the plant holds its FWS setpoint after ≥ 20 simulated minutes',
        test: (c) =>
          c.cp.itLoadPct >= 110 && c.cp.ambientC >= 35 && c.f.chillersFailed >= 1 && allHeld(c) && gpuMax(c) < c.alarmCfg.gpuWarnC && noCritical(c) &&
          c.snap.t >= 1200 && Math.abs(c.snap.plant.tSup - c.cp.fwsSupplyC) < 0.3,
      },
    ],
    hint: 'The facility water cannot get colder than the dry coolers plus one chiller allow. Raise the FWS setpoint to what the plant can hold, then raise the TCS setpoint to stay above it (+ approach). Run at 60× and watch the plant readout.',
    debrief: 'You traded GPU temperature margin for plant capacity: warm-water cooling. Check how much margin remains to the 85 °C throttle point.',
    solution: { phases: [{ acts: [{ do: 'baseline' }, { do: 'cooling', p: { ambientC: 35, itLoadPct: 110, fwsSupplyC: 33, tcsSupplySetC: 37 } }, { do: 'faults', p: { chillersFailed: 1 } }], runS: 1800 }] },
  },
  assignment: {
    brief: 'A new hall has 4.0 MW of IT power capacity. You plan racks of 120 kW and keep 10 % headroom for growth and measurement error.',
    given: ['IT capacity 4,000 kW', 'Rack 120 kW', 'Headroom 10 %'],
    ask: 'How many racks can you install?',
    unit: 'racks',
    answer: 30,
    tol: 0,
    solution: ['Usable = 4,000 × 0.9 = 3,600 kW.', '3,600 / 120 = 30 racks.', 'Then check: CDU per row, busway per row, UPS per side in 2N, and plant on the hot day.'],
    reflect: 'List the next three checks you would make for those 30 racks, and the number each check needs.',
  },
}

export const MODULES_B = [M7, M8, M9, M10, M11, M12]
