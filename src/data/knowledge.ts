import { GPU_KB } from './gpuArch'
/**
 * Component knowledge base. Every inspectable object in the scene maps to one key.
 * Five fields per entry (matches the learning spec):
 *  what · why · interactions · engineering (real-world considerations)
 */

export type KbCategory = 'Facility' | 'Cooling' | 'Power' | 'Network' | 'Rack' | 'Server' | 'GPU'

export interface KbEntry {
  title: string
  category: KbCategory
  what: string
  why: string
  interactions: string
  engineering: string[]
  /** shows the B200/B300 spec comparison card */
  showSpecs?: boolean
}

export const KB: Record<string, KbEntry> = {
  /* ───────── Facility ───────── */
  'white-space': {
    title: 'White space (data hall)',
    category: 'Facility',
    what: 'The data hall floor where the IT racks stand. This hall uses a slab floor with overhead power busway, overhead coolant headers and overhead fibre trays.',
    why: 'Layout fixes how far power and coolant have to travel, how much air must be handled, and how many racks fit. AI halls are now limited by power and heat rejection per rack, not by floor area.',
    interactions: 'Gets power from the electrical room and rejects heat through the CDUs to the facility water loop. Servers still reject some leftover heat to the room air, which the hall air handling has to remove.',
    engineering: [
      'Floor loading: a fully loaded liquid-cooled HGX rack plus coolant can exceed 1,500 kg. Check the structural rating of the slab.',
      'Clearances: allow at least 1.2 m in front of racks for pulling out servers (a 4U HGX chassis is ~0.8–0.9 m deep) and service carts.',
      'Leak detection cable runs under and alongside every liquid-cooled row.',
    ],
  },
  'cold-aisle': {
    title: 'Cold aisle (contained)',
    category: 'Facility',
    what: 'The aisle the rack fronts face. Cool supply air enters the servers here. Glass roof panels and end doors contain the aisle so supply air cannot mix with hot exhaust.',
    why: 'Direct liquid cooling removes most of the heat, but DIMMs, NICs, drives and PSUs are often still air-cooled. Containment keeps that leftover air cooling efficient.',
    interactions: 'Fed by the CRAH/fan-wall units. Servers draw air through to the hot aisle.',
    engineering: [
      'With ~80 % liquid capture, a 120 kW rack still rejects ~24 kW to air, which is more than a whole legacy rack.',
      'ASHRAE recommended inlet air range: 18–27 °C.',
    ],
  },
  'hot-aisle': {
    title: 'Hot aisle / service aisle',
    category: 'Facility',
    what: 'The aisle the rack rears face. Server exhaust air exits here, and this is where technicians reach the rear coolant manifolds and rack PDUs.',
    why: 'Rear access carries the liquid quick-disconnects and power feeds, so it is where most hands-on DLC service happens.',
    interactions: 'Hot air returns to the cooling units. Overhead coolant drops and busway tap-offs land here.',
    engineering: [
      'Hot-aisle temperatures can exceed 40 °C. Plan technician safety and working time.',
      'Keep drip trays and absorbent kits close to the manifold quick-disconnects.',
    ],
  },
  cdu: {
    title: 'Coolant Distribution Unit (in-row CDU)',
    category: 'Cooling',
    what: 'A cabinet holding a liquid-to-liquid plate heat exchanger, redundant pumps, filtration, an expansion tank, and sensors for temperature, pressure and flow. It separates the clean technology cooling system (TCS) loop that feeds the servers from the facility water system (FWS).',
    why: 'Cold plates have micro-channels (~100 µm) that need tightly controlled, filtered and chemically treated coolant at a set supply temperature and pressure. Facility water cannot provide that directly.',
    interactions: 'Pumps TCS coolant to the rack manifolds. Hot return coolant gives its heat to the facility water in the plate heat exchanger. The facility water then carries the heat to dry coolers, cooling towers or chillers.',
    engineering: [
      'Size on heat to liquid (kW) at the design approach temperature: TCS supply minus FWS supply, often 2–5 K.',
      'Pumps are typically N+1 with automatic changeover. Check flow while one pump is failed.',
      'Filtration is typically ≤50 µm (follow the OEM cold-plate spec).',
      'Capacity ratings are OEM-certified at stated temperatures. This simulator does not replace them.',
    ],
  },
  'cdu-pump': {
    title: 'CDU circulation pump',
    category: 'Cooling',
    what: 'A variable-speed centrifugal pump that drives the TCS loop. This CDU has two: one duty pump and one standby, so it is N+1.',
    why: 'Pump flow sets the coolant ΔT: ΔT = Q / (ṁ·cp). Losing flow means the cold plates lose cooling within seconds.',
    interactions: 'Draws warm return coolant and pushes it through the heat exchanger and filter to the supply header. Its operating point is where the pump curve meets the system curve.',
    engineering: [
      'Affinity laws: flow ∝ speed, head ∝ speed², power ∝ speed³. Running at 80 % speed needs only about half the power of 100 %.',
      'Two pumps in parallel do not double the flow: the system curve (Δp = k·V̇²) gets steeper. Try it in the Cooling tab.',
      'Duty/standby changeover must happen faster than the GPUs heat up. Check the controller logic and keep the standby pump healthy.',
      'Pump model in the simulator: shutoff head 4 bar, one pump at 100 % gives 1.2 × design flow (assumptions).',
    ],
  },
  'cdu-hx': {
    title: 'Liquid-to-liquid plate heat exchanger',
    category: 'Cooling',
    what: 'A stack of thin corrugated stainless plates. Warm TCS coolant and cooler facility water flow in alternate channels, in opposite directions.',
    why: 'It moves the heat out of the clean server loop without mixing the two fluids. Its size (UA) sets the approach temperature: how close the TCS supply can get to the FWS supply.',
    interactions: 'TCS return (from the pumps) in → TCS supply out. FWS supply in → FWS return out. The control valve sets the FWS flow.',
    engineering: [
      'ε-NTU method: Q = ε · C_min · (T_hot,in − T_cold,in), where NTU = UA / C_min.',
      'The simulator calibrates UA so that at the CDU\'s rated duty the approach is 3 K (assumption). Real ratings come from the CDU datasheet.',
      'Fouling reduces UA over time. Keep a margin and monitor the approach temperature trend.',
    ],
  },
  'cdu-filter': {
    title: 'Strainer / filter',
    category: 'Cooling',
    what: 'A fine filter in the TCS supply line that catches particles before they reach the cold-plate micro-channels.',
    why: 'Micro-channels around 100 µm wide clog easily. A blocked cold plate starves its GPU of flow.',
    interactions: 'Downstream of the HX and upstream of the supply header. Differential-pressure sensors across it show when it is loading up.',
    engineering: ['Rising Δp across the filter is an early warning sign; plan element changes before it limits flow.', 'Follow the cold-plate OEM\'s filtration rating (often 25–50 µm).'],
  },
  'cdu-expansion': {
    title: 'Expansion tank / pressurisation',
    category: 'Cooling',
    what: 'A pre-charged vessel that absorbs coolant expansion as temperature changes, and keeps a minimum static pressure at the pump suction.',
    why: 'Without enough suction pressure the pump cavitates. A slowly falling static pressure is the classic sign of a small leak.',
    interactions: 'Connected at the pump suction. It sets the reference pressure for the whole loop (1.5 bar(g) in the simulator).',
    engineering: ['Trend the static pressure: a steady drop with no temperature change means coolant is being lost.'],
  },
  'cdu-valve': {
    title: 'FWS control valve',
    category: 'Cooling',
    what: 'A motorised valve on the facility-water side that the CDU controller opens or closes to hold the TCS supply temperature setpoint.',
    why: 'It is how the CDU follows the load. If it is 100 % open and the setpoint still is not met, the CDU has run out of heat-rejection capacity.',
    interactions: 'Controller reads the TCS supply temperature → valve position → FWS flow through the HX.',
    engineering: ['A valve that sits near 100 % open means no margin. Check FWS temperature, FWS flow availability and HX fouling.'],
  },
  'cdu-controller': {
    title: 'CDU controller & sensors',
    category: 'Cooling',
    what: 'A PLC with temperature, pressure, flow, leak and conductivity sensors. It runs the pump-speed and valve control loops and reports to the BMS/DCIM.',
    why: 'Gives automatic failover (standby pump start) and the telemetry engineers need for diagnosis.',
    interactions: 'Out-of-band network → DCIM. Commands the pumps and the control valve. Raises alarms.',
    engineering: ['Typical points: supply/return temperatures, differential pressure, flow, pump status and speed, valve position, leak detection, coolant quality.'],
  },
  'tcs-supply': {
    title: 'TCS supply header (cool)',
    category: 'Cooling',
    what: 'The overhead pipe carrying cool technology-loop coolant from the CDU to each rack\'s supply manifold.',
    why: 'It must deliver the required flow to every rack at a balanced pressure. If some racks get too little flow, their GPUs throttle.',
    interactions: 'CDU pump outlet → header → drop to each rack → rack supply manifold → servers.',
    engineering: [
      'Reverse-return piping or balancing valves equalise pressure drop between near and far racks.',
      'Use isolation valves on every drop so a single rack can be serviced without draining the loop.',
      'Material compatibility: stainless steel or approved polymers. Avoid mixed metals that cause galvanic corrosion.',
    ],
  },
  'tcs-return': {
    title: 'TCS return header (warm)',
    category: 'Cooling',
    what: 'The overhead pipe carrying heated coolant from the racks back to the CDU heat exchanger.',
    why: 'Return temperature shows how much heat was picked up: ΔT = Q / (ṁ·cp). A rising return temperature at constant flow means more load or less flow.',
    interactions: 'Rack return manifolds → header → CDU heat exchanger.',
    engineering: [
      'Install air vents at high points. Trapped air reduces cold-plate performance and causes pump cavitation.',
      'Insulation is usually not needed on warm-water return, but check condensation risk on the supply side.',
    ],
  },
  'fws-loop': {
    title: 'Facility water system (FWS)',
    category: 'Cooling',
    what: 'The building\'s primary water loop. It takes heat from all CDUs and carries it to heat-rejection plant.',
    why: 'This is where the heat finally leaves the building. Warmer supply water (W32–W45 classes) allows dry coolers or free cooling instead of compressors, which cuts PUE.',
    interactions: 'CDU heat exchangers ↔ facility pumps ↔ dry coolers, cooling towers or chillers.',
    engineering: [
      'ASHRAE liquid-cooling classes (W17…W+) define facility supply temperature ranges.',
      'Plan for N+1 pumps and N+1 heat-rejection units, and possibly a trim chiller for hot days.',
    ],
  },
  busway: {
    title: 'Overhead busway',
    category: 'Power',
    what: 'An enclosed copper or aluminium busbar trunk running above the racks, with plug-in tap-off boxes feeding each rack.',
    why: 'A 100+ kW rack needs several high-amperage feeds. Busway allows high current density and fast reconfiguration without new cable pulls.',
    interactions: 'Fed from the floor PDU/RPP or directly from UPS output switchboards. Tap-offs feed the rack PDUs. A and B busways give dual-feed redundancy.',
    engineering: [
      'Three-phase power P = √3 · V_LL · I · PF. At 415 V, 1 A of three-phase current ≈ 0.72 kW at unity power factor.',
      'Size tap-off breakers so the load runs at ≤80 % continuous (check local code).',
      'In 2N each busway normally carries about half its row. If the other side fails it carries the whole row, so rate it for the full row current. Try a 1,250 A busway in the Power tab and fail side A.',
      'Loss = 3·I²·R per run. It is small for busway (~0.1 % here), but voltage drop limits long runs.',
    ],
  },
  'fiber-tray': {
    title: 'Fibre / cable tray',
    category: 'Network',
    what: 'An overhead tray carrying optical fibre from server NICs to leaf switches, and from leaf switches to the spine.',
    why: 'An 8-GPU server has 8 compute-fabric ports plus frontend and management links. Hundreds of fibres per rack need planned routing and bend-radius control.',
    interactions: 'Server OSFP/QSFP ports → leaf switches (often in dedicated network racks) → spine layer.',
    engineering: [
      'Rail-optimised fabrics connect GPU n of every server to the same leaf, which reduces hop count for collective operations.',
      'Keep fibre trays physically separate from power busway, and follow the bend radius for each cable type.',
    ],
  },
  'network-rack': {
    title: 'Network rack (leaf switches)',
    category: 'Network',
    what: 'A rack holding the compute-fabric leaf switches (InfiniBand or Ethernet) and patch panels for this row.',
    why: 'GPU-to-GPU traffic between servers (all-reduce, all-to-all) crosses this fabric. Its bandwidth and latency directly limit training scale-out.',
    interactions: 'Downlinks to server NICs, uplinks to spine switches. Managed by a separate out-of-band network.',
    engineering: [
      'Non-blocking design: leaf uplink bandwidth = downlink bandwidth.',
      'Switch power is significant (often 1–2 kW per switch). Many fabric switches are air-cooled.',
    ],
  },
  switchgear: {
    title: 'Medium/low-voltage switchgear',
    category: 'Power',
    what: 'A lineup of circuit breakers, protection relays and metering that distributes power from the transformers to the UPS systems and mechanical loads.',
    why: 'It isolates faults selectively so a short circuit trips only the nearest breaker, not the whole facility.',
    interactions: 'Transformer secondary → main breaker → feeders to UPS, mechanical plant and lighting. Generator paralleling or ATS ties in here.',
    engineering: [
      'Selective coordination study and arc-flash study are mandatory engineering deliverables.',
      'A 2N topology uses two fully independent lineups (A and B).',
      'In this simulator each LV board is fed by its transformer or, through an automatic transfer switch (ATS), by its generator. It feeds its UPS and half of the mechanical plant.',
    ],
  },
  ups: {
    title: 'Uninterruptible Power Supply (UPS)',
    category: 'Power',
    what: 'A double-conversion (AC→DC→AC) system that conditions power and carries the load from batteries when utility power fails, until the generators take over.',
    why: 'GPU training jobs can lose hours of work if power is interrupted. The UPS covers the seconds to minutes before the generator starts.',
    interactions: 'Fed from switchgear, discharges the battery during outages, and feeds the PDUs and busway.',
    engineering: [
      'AI load steps are large and fast (synchronised GPU power swings). Confirm UPS and generator transient response.',
      'Efficiency is typically 95–97 % in double conversion and higher in eco-mode. Losses become heat the room must handle.',
      'Static bypass: on an internal fault or a sustained overload the UPS transfers the load straight to its input. The load stays up, but it is no longer protected from a utility outage.',
      'In 2N each UPS normally runs below 50 % of its rating so that it can take the whole load. That low loading is also where efficiency is worst.',
      'Walk-in: after the generator connects, the UPS ramps its input over several seconds so the generator does not see the full load step at once. The battery covers the difference.',
    ],
  },
  battery: {
    title: 'Battery energy storage (UPS batteries)',
    category: 'Power',
    what: 'Lithium-ion (or VRLA) battery cabinets that give the UPS ride-through energy.',
    why: 'Runtime = usable energy / load. It only needs to cover generator start and transfer, typically sized for 5–10 minutes.',
    interactions: 'DC bus of the UPS. Monitored by a battery management system (BMS).',
    engineering: [
      'Li-ion rooms need fire detection and suppression strategies according to the applicable codes.',
      'Battery capacity fades with age. Size for end-of-life capacity.',
      'After an outage the UPS recharges the battery. That recharge power is extra load on the generator or utility.',
    ],
  },
  rpp: {
    title: 'Floor PDU / Remote Power Panel',
    category: 'Power',
    what: 'A transformer or panelboard that takes UPS output and splits it into branch circuits or busway feeds for the hall.',
    why: 'It provides branch protection and metering close to the load.',
    interactions: 'UPS output → PDU/RPP → busway or rack whips → rack PDUs.',
    engineering: ['Metering at this level supports PUE measurement (IT energy).'],
  },
  transformer: {
    title: 'Utility transformer',
    category: 'Power',
    what: 'Steps the utility\'s medium voltage (e.g. 11–33 kV) down to the low-voltage distribution level (e.g. 400/415 V).',
    why: 'This is the first link in the power chain, and its kVA rating caps the IT capacity of the facility.',
    interactions: 'Utility feed → transformer → switchgear. Usually 2N (two utility feeds or two transformers).',
    engineering: [
      'Size in kVA: kVA = kW / PF. Allow for harmonics and future growth.',
      'Transformer losses (~1–2 %) add to the facility overhead.',
    ],
  },
  generator: {
    title: 'Standby generator',
    category: 'Power',
    what: 'A diesel or gas generator set that supplies long-duration backup power when the utility fails.',
    why: 'UPS batteries last minutes. Generators carry the site for hours to days.',
    interactions: 'Starts on utility loss, the ATS or paralleling switchgear transfers the load, and the UPS rides through the gap.',
    engineering: [
      'Test regularly under load. Confirm the generator can accept large load steps.',
      'Typical sequence: confirm the utility loss (a few seconds), crank, reach rated voltage and frequency (~10 s for standby sets), transfer, then the UPS walks its load in.',
      'If the generator fails to start, the battery runtime is all you have. Watch the battery state of charge in the Power tab.',
    ],
  },
  'utility-feed': {
    title: 'Utility medium-voltage incomer',
    category: 'Power',
    what: 'The point where the grid connection enters the site, usually a ring main unit or MV switchgear with protection relays and revenue metering.',
    why: 'An AI campus is a multi-megawatt grid customer. Connection capacity, and how long it takes to obtain, often decide where a site can be built.',
    interactions: 'Grid → MV incomer → step-down transformer → LV switchboard. A 2N site ideally takes two independent feeds, but often both come from the same grid substation. That is why a full site outage, losing both A and B, is the case to design for.',
    engineering: [
      'Three-phase MV current I = P / (√3 · V · PF). 4 MW at 11 kV is ~215 A.',
      'Large synchronised GPU load swings can cause grid flicker and harmonic issues. Utilities may require studies or load-smoothing.',
    ],
  },
  ats: {
    title: 'Automatic transfer switch (ATS)',
    category: 'Power',
    what: 'A switch that moves the LV board from the utility transformer to the generator when the utility fails, and back again once it is stable.',
    why: 'It is the hand-over point between utility and backup power. Its timing decides how long the UPS batteries must carry the load.',
    interactions: 'Watches utility voltage and frequency, starts the generator, transfers when the generator is ready, and retransfers after a stable-utility delay.',
    engineering: [
      'Retransfer delays are typically several minutes so that the site does not go back onto a flickering grid. The simulator uses 30 s so that you can watch it.',
      'Open transitions cause a short break that the UPS bridges. Closed transitions briefly parallel the generator with the grid and need utility approval.',
    ],
  },
  'dry-cooler': {
    title: 'Dry cooler / cooling tower',
    category: 'Cooling',
    what: 'A heat-rejection unit that dumps facility-water heat to outdoor air: through finned coils and fans (dry cooler) or through evaporation (cooling tower).',
    why: 'Warm-water DLC lets these units run without compressors most of the year. This is a major PUE advantage.',
    interactions: 'FWS return → heat-rejection unit → FWS supply (cooler) → CDUs.',
    engineering: [
      'Capacity depends on outdoor dry-bulb or wet-bulb temperature. Design to the local extreme-weather condition.',
      'Cooling towers use water and need treatment. Dry coolers use none but need more fan power and area.',
    ],
  },
  chiller: {
    title: 'Chiller (trim / air-side)',
    category: 'Cooling',
    what: 'A compressor-based refrigeration machine that produces colder water than outdoor air alone can provide.',
    why: 'Used for the air-cooled leftover load (CRAH units) and as a trim stage on extreme days. It is the most energy-intensive part of cooling.',
    interactions: 'Facility water ↔ chiller evaporator. The condenser rejects heat to a cooling tower or air.',
    engineering: ['Coefficient of performance (COP) is typically 4–7. Every kW of chiller cooling costs about 0.15–0.25 kW of electricity.'],
  },
  'facility-pumps': {
    title: 'Facility water pumps',
    category: 'Cooling',
    what: 'Variable-speed pumps that circulate the facility water loop between the CDUs and the heat-rejection plant.',
    why: 'Without facility flow the CDUs cannot reject heat, and TCS temperatures climb within minutes.',
    interactions: 'Controlled on differential pressure. N+1 redundant.',
    engineering: ['Affinity laws: flow ∝ speed, head ∝ speed², power ∝ speed³. Slowing pumps saves a lot of energy.'],
  },

  /* ───────── Rack ───────── */
  rack: {
    title: 'High-density AI rack (48U, liquid-cooled)',
    category: 'Rack',
    what: 'A 600 mm × 1200 mm, 48U cabinet holding up to eight 4U liquid-cooled HGX servers (64 GPUs), plus leaf and management switches, rear coolant manifolds and rack PDUs.',
    why: 'Rack density determines the power feed, the coolant flow and the floor loading. At ~115–120 kW per rack, these are no longer ordinary IT racks.',
    interactions: 'Overhead coolant drops feed the rear manifolds. Busway tap-offs feed the rack PDUs. Fibre runs from the server NICs up to the trays.',
    engineering: [
      'Rack-level cooling capacity (manifold and quick-disconnect flow ratings) is a different limit from facility capacity (CDU, FWS and heat rejection). Both must be satisfied.',
      'Separate B200 servers and B300 servers may share a rack if power, cooling and network budgets allow. Mixing B200 and B300 GPUs inside one HGX server is not a standard configuration; it would need explicit OEM validation.',
    ],
  },
  'rack-door': {
    title: 'Perforated front door',
    category: 'Rack',
    what: 'A perforated steel door that gives physical security while letting cold-aisle air reach the server inlets.',
    why: 'The open area (≥64 % typical) limits the air pressure drop.',
    interactions: 'Click the door to open or close it in the simulator.',
    engineering: ['Keep blanking panels in all unused U positions so hot air cannot recirculate to the front.'],
  },
  'rack-manifold': {
    title: 'Rack coolant manifold (vertical)',
    category: 'Cooling',
    what: 'Vertical supply (blue) and return (red) pipes at the rack rear, with one dripless quick-disconnect (QD) pair per server.',
    why: 'They split the rack flow evenly between servers so each one gets its required L/min.',
    interactions: 'Overhead drop → supply manifold → server QD → internal cold plates → return QD → return manifold → overhead return.',
    engineering: [
      'QDs are rated for flow and pressure drop. Check the manifold-plus-QD pressure drop at full rack flow.',
      'Top-fed manifolds need air vents. Bottom-fed manifolds need drains.',
    ],
  },
  'rack-pdu': {
    title: 'Rack PDU (0U, vertical)',
    category: 'Power',
    what: 'A vertical power strip at the rear of the rack with high-current outlets and per-outlet metering, fed from a busway tap-off.',
    why: 'Each server has several PSUs. Splitting them across PDU A and PDU B means the server keeps running if one feed fails.',
    interactions: 'Busway tap-off → rack PDU → server PSU inputs.',
    engineering: [
      'In a 2N design each feed must carry the full rack load alone, so a 120 kW rack needs 120 kW on A and 120 kW on B.',
      'Monitor phase balance.',
    ],
  },
  'tor-switch': {
    title: 'Frontend leaf switch (in-rack)',
    category: 'Network',
    what: 'A 1U Ethernet switch for the frontend network: storage, user access, orchestration.',
    why: 'Keeps storage and management traffic off the GPU compute fabric.',
    interactions: 'Server frontend NICs/DPUs → this leaf → frontend spine.',
    engineering: ['Power and the 0.8 kW value used here are an assumption. Check the switch datasheet.'],
  },
  'mgmt-switch': {
    title: 'Out-of-band management switch',
    category: 'Network',
    what: 'A 1U switch connecting every BMC (baseboard management controller), PDU, CDU and sensor.',
    why: 'Engineers must still be able to reach hardware when the main network or the OS is down. This is how telemetry and power-cycling work.',
    interactions: 'BMC ports, PDU and CDU controllers → OOB network → DCIM/monitoring.',
    engineering: ['Keep this network isolated and secured. It gives power and firmware control over every server.'],
  },

  /* ───────── Server ───────── */
  'hgx-b200': {
    title: 'HGX B200 8-GPU server (liquid-cooled)',
    category: 'Server',
    what: 'A 4U OEM server built around the NVIDIA HGX B200 baseboard: 8 B200 SXM GPUs joined by 5th-gen NVLink through NVSwitch, plus 2 host CPUs, system memory, NVMe storage and 8 compute NICs.',
    why: 'The 8-GPU HGX node is the basic building block of AI clusters. Its power and heat drive everything upstream.',
    interactions: 'Coolant QDs at the rear connect to the rack manifold. Rear PSUs connect to rack PDUs A and B. Compute NICs connect to the leaf fabric.',
    engineering: [
      'The physical layout shown here is schematic. Component placement varies by OEM.',
      'The DGX B200 reference system is 10U and air-cooled. Liquid-cooled HGX systems are OEM designs with their own power and flow specs.',
      'Do not mix B200 and B300 GPUs in one HGX server. The baseboard is a matched 8-GPU assembly.',
    ],
    showSpecs: true,
  },
  'hgx-b300': {
    title: 'HGX B300 8-GPU server (liquid-cooled)',
    category: 'Server',
    what: 'A 4U OEM server built around the NVIDIA HGX B300 (Blackwell Ultra) baseboard: 8 B300 SXM GPUs, NVLink 5, 2 host CPUs and 8 ConnectX-8 800 Gb/s NICs.',
    why: 'B300 raises dense FP4 throughput (~1.5× B200 according to NVIDIA) and HBM capacity. It also raises the per-server power and cooling demand.',
    interactions: 'Same rack interfaces as B200 (QDs, PDUs, fabric), but different power, flow and network bandwidth requirements.',
    engineering: [
      'Confirm with the OEM that your manifold and QD flow rating covers B300 systems before replacing B200 servers.',
      '800 Gb/s NICs double per-port fabric bandwidth, so leaf and spine switches and optics must match.',
    ],
    showSpecs: true,
  },
  'hgx-baseboard': {
    title: 'HGX baseboard',
    category: 'Server',
    what: 'The large PCB that carries the 8 SXM GPU modules, the NVSwitch chips, and the power delivery and NVLink wiring between them.',
    why: 'It provides all-to-all GPU communication at NVLink bandwidth, which is far faster than PCIe.',
    interactions: 'Connects to the CPU board over PCIe switches. Gets power from the PSU distribution board.',
    engineering: ['The baseboard is validated as a unit. GPUs on it must be identical models.'],
  },
  'gpu-module': {
    title: 'GPU SXM module',
    category: 'GPU',
    what: 'The GPU package (two reticle-sized Blackwell dies plus HBM3e stacks) on an SXM carrier module, mounted on the HGX baseboard.',
    why: 'This is where the AI computation happens and where most of the server\'s heat is produced (around 1 kW per GPU).',
    interactions: 'NVLink to NVSwitch, PCIe to host and NICs. Cooled by the cold plate clamped on top.',
    engineering: [
      'GPU TDP is configurable by the OEM or operator. Check the TDP your system is shipped and validated at.',
      'Power delivery (VRMs) on the module also needs cooling.',
    ],
    showSpecs: true,
  },
  'gpu-cold-plate': {
    title: 'GPU cold plate',
    category: 'Cooling',
    what: 'A copper block with internal micro-channels, clamped to the GPU package through thermal interface material (TIM). Coolant flows through the channels and removes heat by forced convection.',
    why: 'Water carries roughly 3,500× more heat per unit volume than air. This lets ~1 kW per GPU be removed in a compact space.',
    interactions: 'Supply coolant enters (blue fitting) → micro-channels → exits warmer (red fitting) → server return line.',
    engineering: [
      'Case temperature ≈ local coolant temperature + P_gpu × R_th. R_th falls as flow rises, roughly ∝ flow^-0.8.',
      'The pressure drop across the cold plate is the main resistance in the server loop.',
      'Fine micro-channels clog easily, so filtration and coolant chemistry are critical.',
    ],
  },
  nvswitch: {
    title: 'NVLink Switch chip',
    category: 'GPU',
    what: 'A switch ASIC on the HGX baseboard that connects all 8 GPUs to each other over NVLink. DGX B200 lists 2 NVSwitch chips.',
    why: 'Every GPU can talk to every other GPU at full NVLink bandwidth (1.8 TB/s per GPU). This is essential for tensor-parallel and expert-parallel models.',
    interactions: 'NVLink lanes from each GPU module. Liquid- or air-cooled depending on the OEM design.',
    engineering: ['NVLink bandwidth stays inside the server. Traffic between servers uses the NIC fabric.'],
  },
  cpu: {
    title: 'Host CPU',
    category: 'Server',
    what: 'The x86 processor that runs the OS, loads data, schedules GPU work and manages I/O. DGX B200 uses Intel Xeon Platinum 8570, and DGX B300 uses Xeon 6776P.',
    why: 'Slow data loading or preprocessing on the CPU can starve the GPUs.',
    interactions: 'PCIe to GPUs, NICs and NVMe. Memory channels to the DIMMs. Liquid-cooled through its own cold plate.',
    engineering: ['CPU power is several hundred watts each, and most DLC designs cool it with a cold plate.'],
  },
  'cpu-cold-plate': {
    title: 'CPU cold plate',
    category: 'Cooling',
    what: 'A smaller cold plate on each CPU, plumbed in the same server loop as the GPU plates.',
    why: 'Removing CPU heat with liquid reduces fan power and the air heat load.',
    interactions: 'Server supply manifold → CPU plate → return.',
    engineering: ['Plates are arranged in series or in parallel depending on the OEM. Series plates see warmer inlet coolant downstream.'],
  },
  dimm: {
    title: 'DDR5 system memory (DIMMs)',
    category: 'Server',
    what: 'Registered DDR5 modules attached to the CPUs. DGX B200 ships with 2 TB, configurable to 4 TB.',
    why: 'Holds datasets, checkpoints in transit, and CPU-side buffers.',
    interactions: 'CPU memory controllers. Often air-cooled, which contributes to leftover air heat.',
    engineering: ['DIMMs are a significant share of the air-cooled leftover load in DLC servers.'],
  },
  nvme: {
    title: 'NVMe SSDs',
    category: 'Server',
    what: 'Front-loading NVMe drives for local datasets and checkpoint caching, plus small boot drives.',
    why: 'Fast local storage cuts GPU idle time while loading data and checkpoints.',
    interactions: 'PCIe to the CPU or PCIe switches. Air-cooled from the front intake.',
    engineering: ['Hot-swappable. Check the drive temperatures when front airflow is reduced.'],
  },
  nic: {
    title: 'Compute fabric NICs',
    category: 'Network',
    what: 'One high-speed NIC per GPU: ConnectX-7 (400 Gb/s) in DGX B200, ConnectX-8 (800 Gb/s) in DGX B300. Each connects to the scale-out fabric.',
    why: 'Collective operations across servers run over these links. One NIC per GPU gives a matched, rail-optimised topology.',
    interactions: 'PCIe or direct links to the GPUs (GPUDirect RDMA) → OSFP optics → leaf switches.',
    engineering: ['Optical transceivers draw roughly 15–20 W each at 800G. They are a notable air-heat source.'],
  },
  psu: {
    title: 'Power supply units (PSUs)',
    category: 'Power',
    what: 'Hot-swap AC→DC power supplies at the rear of the server. The liquid-cooled servers here use 4 × 6.6 kW Titanium PSUs in a 2+2 arrangement, two on feed A and two on feed B (a Supermicro 4U DLC HGX B200 example). NVIDIA\'s air-cooled DGX B200 uses 6 × 3.3 kW (5+1) and the DGX B300 uses 12 PSUs (N+N).',
    why: 'Split across feeds A and B, so a whole feed can fail without the server going down.',
    interactions: 'Rack PDU A/B → PSUs → 54 V/12 V DC distribution → GPU and CPU voltage regulators.',
    engineering: [
      'Check the N+N claim: with half the PSUs lost, can the remaining ones carry peak load?',
      'PSU efficiency (~94–96 %, Titanium class) loss becomes heat.',
      'Here, with one feed lost, two 6.6 kW PSUs (13.2 kW DC) must carry a server budgeted at up to 15 kW input. At full load the simulator applies a power cap (power-brake style) to the GPUs. Fail a side in the Power tab at 100 % load to see it.',
    ],
  },
  fans: {
    title: 'Fans (leftover air cooling)',
    category: 'Server',
    what: 'A reduced set of fans that cool the components without cold plates: DIMMs, NICs, drives, VRMs and PSUs.',
    why: 'Liquid cooling removes most of the heat, but not all of it. Fan power is still part of IT power.',
    interactions: 'Draw cold-aisle air in and exhaust it to the hot aisle.',
    engineering: ['Fan power scales with speed³. DLC servers save a lot of fan power compared with air-cooled ones.'],
  },
  'server-qd': {
    title: 'Server quick-disconnects (QDs)',
    category: 'Cooling',
    what: 'A dripless blind-mate or hand-mated coupling pair (blue supply, red return) at the server rear.',
    why: 'Let a server be removed without draining the rack loop.',
    interactions: 'Rack manifold ↔ server internal manifold.',
    engineering: ['Every connection cycle risks a few drops. Follow OEM disconnect procedures and inspect the O-rings.'],
  },
  'server-tubing': {
    title: 'Internal coolant tubing / manifold',
    category: 'Cooling',
    what: 'The hoses and the small manifold inside the server that distribute coolant from the QDs to each GPU, CPU and NVSwitch cold plate.',
    why: 'Each plate must get its share of flow. If one branch is starved, that GPU overheats.',
    interactions: 'QD supply → internal manifold → cold plates → return manifold → QD return.',
    engineering: ['Leak sensors are often placed under the tubing. A leak alert should trigger isolation of that server.'],
  },
}

export const KB_KEYS = Object.keys(KB)

// GPU-architecture parts (Stage 8 explorer) share the same knowledge base
Object.assign(KB, GPU_KB)
