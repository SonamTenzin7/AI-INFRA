/* Curriculum modules 1–6. Facts about NVIDIA hardware come from src/data/hardware.ts and
   src/data/gpuArch.ts (both carry their sources). Everything else is general engineering practice;
   numbers marked "example" are worked examples, not product data. */
import { CHIP_ROWS } from '../data/gpuArch'
import { SYSTEMS } from '../data/hardware'
import { FLUIDS, flowLpmForHeat } from '../sim/coolant'
import { allHeld, fx, gpuMax, itemType, noThrottle, rackOf, row } from './helpers'
import type { Module } from './types'

const PG = FLUIDS.pg25

export const M1: Module = {
  id: 'm1',
  n: 1,
  title: 'Data centre fundamentals',
  minutes: 25,
  objectives: [
    'Describe how electrical power becomes computation and then heat that must be removed.',
    'Name the main spaces of a data centre: white space, aisles, electrical and mechanical rooms.',
    'Calculate and interpret PUE.',
    'Explain N, N+1 and 2N redundancy.',
  ],
  lesson: [
    {
      h: 'Power in, heat out',
      p: [
        'A data centre turns electrical energy into computation. Almost every watt that reaches the IT equipment ends up as heat in the room or in the coolant, so the power system and the cooling system are sized together.',
        'The white space holds the IT racks. The grey space holds what supports them: switchgear, transformers, UPS and batteries, generators, and the cooling plant (CDUs, pumps, chillers, dry coolers).',
      ],
    },
    {
      h: 'Why AI changed the building',
      p: [
        'Traditional enterprise racks drew roughly 5–15 kW and were cooled by air. An 8-GPU HGX server alone is in the 14–15 kW class (DGX reference maxima), so a rack of eight draws over 110 kW.',
        'Air cannot carry that much heat out of a rack, so AI halls use direct liquid cooling (DLC): cold plates on the GPUs and CPUs, fed by coolant from a coolant distribution unit (CDU). Some heat (fans, memory, PSUs, network) still goes to air.',
      ],
    },
    {
      h: 'Cold aisle, hot aisle',
      p: [
        'Racks face each other across a cold aisle where conditioned air enters the equipment, and back onto a hot aisle where warm air leaves. Containment stops the two streams mixing, which would waste cooling energy.',
        'In this hall, rear manifolds, busways and fibre trays run behind and above the racks.',
      ],
    },
    {
      h: 'Efficiency: PUE',
      p: [
        'Power usage effectiveness (PUE) = total facility energy ÷ IT equipment energy (The Green Grid; ISO/IEC 30134-2). A PUE of 1.0 would mean zero overhead.',
        'The overhead is cooling (pumps, fans, chillers), electrical losses (transformers, UPS, distribution) and lighting and controls. Liquid-cooled halls with warm facility water can run well below 1.3 because they need little compressor cooling.',
        'Measure PUE over a year: it changes with weather and load. An instant reading, like the one on the dashboard, is a snapshot.',
      ],
    },
    {
      h: 'Redundancy vocabulary',
      p: [
        'N is the capacity needed for the load. N+1 adds one spare unit (for example 4 pumps where 3 are needed). 2N duplicates the whole system: two independent paths, each able to carry everything.',
        'This simulator’s electrical system is 2N (sides A and B) and each CDU has N+1 pumps (duty and standby). Uptime Institute tiers describe the same ideas: Tier III means any component can be maintained without shutting the load down (concurrently maintainable); Tier IV adds tolerance of any single fault.',
      ],
    },
  ],
  examples: [
    {
      title: 'PUE is money',
      text: 'Example: a 4 MW IT load at PUE 1.5 draws 6 MW from the grid; at PUE 1.2 it draws 4.8 MW. The 1.2 MW difference, running all year, is about 10.5 GWh.',
    },
    {
      title: 'Backups belong somewhere else',
      text: 'In March 2021 a fire destroyed one of OVHcloud’s Strasbourg data-centre buildings. Customers whose backups were in the same site lost data: redundancy inside one building does not protect against losing the building.',
    },
    {
      title: 'Liquid cooling at rack scale',
      text: 'Rack-scale AI systems such as NVIDIA’s NVL72 racks are liquid-cooled, with rack powers reported well above 100 kW: far beyond what air cooling of a single rack can handle.',
    },
  ],
  demos: [
    {
      title: 'Tour the white space',
      text: 'Returns the plant to normal and flies over the hall. Find the cold aisles (rack fronts), hot aisles (rack backs), CDUs at each row end and the network racks at the other end.',
      acts: [{ do: 'baseline' }, { do: 'hall' }, { do: 'inspect', key: 'cold-aisle', ctx: 'Pod 1' }],
      observe: ['Each row has its own CDU and network rack.', 'Pod 1 holds B200 racks, pod 2 B300 racks; two racks are mixed.', 'Click any object to read what it is.'],
    },
    {
      title: 'Follow the energy',
      text: 'Opens the dashboard. Compare IT power with facility power and read the live PUE.',
      acts: [{ do: 'baseline' }, { do: 'dash', tab: 'overview' }],
      observe: ['Facility power − IT power = cooling + electrical losses + misc.', 'PUE tile: facility ÷ IT.', 'The Power tab breaks the losses down by transformer, UPS, busway and PSU.'],
    },
  ],
  calcs: [
    {
      title: 'PUE and annual overhead',
      formula: 'PUE = (P_IT + P_cooling + P_losses + P_misc) / P_IT',
      inputs: [
        { id: 'it', label: 'IT power', unit: 'kW', min: 100, max: 20000, step: 100, value: 3800 },
        { id: 'cool', label: 'Cooling', unit: 'kW', min: 0, max: 10000, step: 10, value: 400 },
        { id: 'loss', label: 'Electrical losses', unit: 'kW', min: 0, max: 5000, step: 10, value: 200 },
        { id: 'misc', label: 'Lighting, controls', unit: 'kW', min: 0, max: 2000, step: 10, value: 40 },
      ],
      compute: (v) => {
        const pue = (v.it + v.cool + v.loss + v.misc) / v.it
        const gwh = ((v.cool + v.loss + v.misc) * 8760) / 1e6
        return { value: pue, unit: '', digits: 3, working: `(${v.it} + ${v.cool} + ${v.loss} + ${v.misc}) / ${v.it} = ${fx(pue, 3)} · overhead ${fx(gwh, 2)} GWh/year` }
      },
    },
  ],
  quiz: [
    {
      q: 'Where does almost all of the electrical energy delivered to a GPU end up?',
      options: ['Stored in the memory', 'As heat, removed by the cooling system', 'Sent back to the grid', 'As light from the status LEDs'],
      answer: 1,
      why: 'Computation does no lasting work on the surroundings, so the energy becomes heat. That is why IT power and cooling capacity are sized together.',
    },
    {
      q: 'A site draws 5.0 MW in total while its IT equipment draws 4.0 MW. What is its PUE?',
      options: ['0.80', '1.00', '1.25', '1.50'],
      answer: 2,
      why: 'PUE = total ÷ IT = 5.0 ÷ 4.0 = 1.25.',
    },
    {
      q: 'Which statement about 2N redundancy is correct?',
      options: [
        'It adds one spare unit to N units',
        'It provides two independent paths, each able to carry the full load',
        'It means the load is shared by two halves, each carrying half and unable to carry more',
        'It is the same as Tier I',
      ],
      answer: 1,
      why: '2N duplicates the whole system. Each side must be able to carry 100 % of the load if the other fails, so in normal operation each runs at or below 50 %.',
    },
    {
      q: 'Why do AI GPU racks use direct liquid cooling?',
      options: ['Liquid is cheaper than air', 'Their heat density (100+ kW per rack) is beyond what air can practically remove', 'GPUs only work when wet', 'It removes the need for any electrical redundancy'],
      answer: 1,
      why: 'Water carries roughly 3,500 times more heat per unit volume than air, so cold plates can remove ~1 kW per GPU in a compact space.',
    },
    {
      q: 'What is the purpose of hot-aisle / cold-aisle containment?',
      options: ['Security', 'To stop hot exhaust air mixing with cold supply air', 'To hold the coolant pipes', 'To reduce cable lengths'],
      answer: 1,
      why: 'Mixing raises inlet temperatures and wastes cooling energy. Containment keeps the streams apart.',
    },
  ],
  challenge: {
    title: 'Find your way inside a server',
    brief: 'Use the 3D view only: select a rack, open its door, pull out a GPU server and open its chassis. The exploration stays free whatever your progress.',
    steps: [
      { label: 'Select a rack (click it)', test: (c) => c.view.selectedRackId !== null },
      { label: 'Open the rack door', test: (c) => c.view.doorOpen },
      { label: 'Pull out a GPU server', test: (c) => (itemType(c.view.pulledItemId) ?? '').startsWith('hgx') },
      { label: 'Open the server chassis', test: (c) => c.view.chassisOpen },
    ],
    hint: 'Click a rack, then “Open door” in the inspector. Click a server face to slide it out, then “Open chassis”.',
    debrief: 'You followed the physical hierarchy hall → rack → server → components. Every part you click has a knowledge entry; the GPUs, cold plates and PSUs also show live values.',
    solution: { phases: [], views: [{ selectedRackId: 'P1-A01', doorOpen: true, pulledItemId: 'P1-A01-S1', chassisOpen: true }] },
  },
  assignment: {
    brief: 'A liquid-cooled AI hall is metered for one hour at steady load.',
    given: ['IT equipment energy: 3,800 kWh', 'Total facility energy: 4,560 kWh'],
    ask: 'What is the PUE for that hour?',
    unit: '',
    answer: 4560 / 3800,
    tol: 0.01,
    solution: ['PUE = total ÷ IT = 4,560 ÷ 3,800 = 1.20.', 'Overhead = 760 kWh, i.e. 20 % on top of the IT energy.'],
    reflect: 'Using the dashboard, which loads make up the overhead in this simulator, and which one would you attack first to lower PUE?',
  },
}

const b300 = (label: string) => CHIP_ROWS.find((r) => r.label === label)?.b300 ?? '?'

export const M2: Module = {
  id: 'm2',
  n: 2,
  title: 'GPU architecture: CUDA, Tensor Cores, HBM and NVLink',
  minutes: 35,
  objectives: [
    'Identify the parts of a Blackwell GPU package and what each does.',
    'Explain the difference between CUDA cores and Tensor Cores.',
    'Use memory bandwidth to estimate memory-bound performance.',
    'Place NV-HBI, NVLink and the network fabric on a bandwidth ladder.',
  ],
  lesson: [
    {
      h: 'Two dies, one GPU',
      p: [
        'A Blackwell GPU is two reticle-sized dies on one package, joined by NVIDIA’s NV-HBI die-to-die link (10 TB/s). NVIDIA lists 208 billion transistors on TSMC 4NP. Software sees a single GPU.',
        'Around the dies sit HBM3e memory stacks; beneath them a substrate and the SXM module with its voltage regulators. A cold plate clamps on top.',
      ],
    },
    {
      h: 'SMs, CUDA cores and Tensor Cores',
      p: [
        `The compute is built from streaming multiprocessors (SMs). For Blackwell Ultra (B300) NVIDIA gives: ${b300('Streaming multiprocessors')}; per SM: ${b300('Per SM')}. NVIDIA’s source does not list these counts for B200.`,
        'CUDA cores execute general scalar work (FP32/INT32) in groups of 32 threads (warps). Tensor Cores multiply small matrix tiles per clock in low precision (FP8, FP6, NVFP4) and deliver almost all AI throughput: dense NVFP4 is 10 PFLOPS for Blackwell and 15 PFLOPS for Blackwell Ultra (NVIDIA).',
      ],
    },
    {
      h: 'The memory system decides real speed',
      p: [
        'Data flows HBM → L2 cache → shared memory / Tensor Memory → Tensor Cores. HBM3e gives about 8 TB/s per GPU (NVIDIA). Capacity: up to 192 GB (Blackwell) and 288 GB (Blackwell Ultra).',
        'Arithmetic intensity = FLOPs per byte moved. If a kernel’s intensity is below the GPU’s ridge point (peak FLOPS ÷ bandwidth), memory bandwidth, not compute, limits it. Token-by-token LLM inference at small batch is the classic memory-bound case.',
      ],
    },
    {
      h: 'Scale-up: NVLink and NVSwitch',
      p: [
        'Each GPU has fifth-generation NVLink: 18 links × 100 GB/s = 1.8 TB/s bidirectional (NVIDIA). In an HGX 8-GPU server the links go to NVSwitch chips so every GPU can reach every other at full NVLink speed.',
        'Bandwidth ladder: inside the package 10 TB/s (NV-HBI) → between GPUs in a server 1.8 TB/s (NVLink) → between servers 400–800 Gb/s per NIC, i.e. 50–100 GB/s (ConnectX-7/8). Each step out is roughly an order of magnitude slower, which shapes how models are split across GPUs.',
      ],
    },
    {
      h: 'Power and heat at the package',
      p: [
        'NVIDIA lists maximum TGP up to 1,200 W (Blackwell) and 1,400 W (Blackwell Ultra); servers are configured lower (this simulator uses 1,000 W and 1,100 W). At about 1 V core voltage that is on the order of a thousand amps, delivered by multiphase VRMs right next to the package.',
        'Nearly all of that power becomes heat in a few square centimetres of silicon, which is why the cold plate and its thermal interface material matter so much (Module 5).',
      ],
    },
  ],
  examples: [
    {
      title: 'Why inference speed tracks HBM bandwidth',
      text: 'Generating one token at batch size 1 reads every weight once. A 70-billion-parameter model in FP8 is ~70 GB, so at 8 TB/s the ideal upper bound is ~114 tokens/s per GPU, regardless of how many PFLOPS the Tensor Cores have.',
    },
    {
      title: 'Lower precision = less memory traffic',
      text: 'Moving from FP8 (1 byte) to NVFP4 (about half a byte plus scale factors) roughly halves the bytes per weight, which raises the memory-bound token rate and lets bigger models fit in HBM.',
    },
    {
      title: 'Parallelism follows bandwidth',
      text: 'Tensor parallelism (splitting each layer) needs the fastest links, so it is kept inside an NVLink domain. Data parallelism exchanges gradients less often and can cross the slower NIC fabric.',
    },
  ],
  demos: [
    {
      title: 'Open the GPU package',
      text: 'Opens the 3D GPU architecture explorer with the HBM stacks selected. Rotate it, toggle Exploded and Cold plate, switch B200/B300, and turn on SM close-up.',
      acts: [{ do: 'gpu', pick: 'hbm' }],
      observe: ['Two dies joined by the NV-HBI bridge.', 'HBM stacks along the die edges, next to the memory controllers.', 'The chip comparison marks what NVIDIA does not state for B200.'],
    },
    {
      title: 'Find the GPUs in a real server',
      text: 'Pulls out a B300 server and opens it. The eight SXM modules sit under cold plates on the HGX baseboard, with the NVSwitch chips between them.',
      acts: [{ do: 'pull', item: 'P2-A01-S1' }, { do: 'chassis' }, { do: 'inspect', key: 'gpu-module', ctx: 'P2-A01 · GPU 1' }],
      observe: ['Click a GPU, a cold plate and the NVSwitch.', 'The inspector shows the B200 vs B300 system specification table.'],
    },
  ],
  calcs: [
    {
      title: 'Memory-bound token rate (batch 1, upper bound)',
      formula: 'tokens/s ≤ HBM bandwidth ÷ (parameters × bytes per parameter)',
      inputs: [
        { id: 'p', label: 'Parameters', unit: 'billion', min: 1, max: 2000, step: 1, value: 70 },
        { id: 'b', label: 'Bytes per parameter', unit: 'B', min: 0.5, max: 4, step: 0.5, value: 1 },
        { id: 'bw', label: 'HBM bandwidth', unit: 'TB/s', min: 1, max: 16, step: 0.5, value: 8 },
      ],
      compute: (v) => {
        const gb = v.p * v.b
        const r = (v.bw * 1000) / gb
        return { value: r, unit: 'tokens/s', digits: 0, working: `${v.bw} TB/s ÷ ${fx(gb, 0)} GB = ${fx(r, 0)} tokens/s` }
      },
      note: 'Ignores KV-cache reads, overlaps and batching; real systems batch many requests to escape this limit.',
    },
    {
      title: 'Ridge point (roofline)',
      formula: 'ridge = peak FLOPS ÷ memory bandwidth  [FLOP/byte]',
      inputs: [
        { id: 'pf', label: 'Peak dense compute', unit: 'PFLOPS', min: 1, max: 30, step: 0.5, value: 5 },
        { id: 'bw', label: 'HBM bandwidth', unit: 'TB/s', min: 1, max: 16, step: 0.5, value: 8 },
      ],
      compute: (v) => {
        const r = (v.pf * 1000) / v.bw
        return { value: r, unit: 'FLOP/byte', digits: 0, working: `${v.pf} PFLOPS ÷ ${v.bw} TB/s = ${fx(r, 0)} FLOP/byte; kernels below this are memory-bound` }
      },
      note: 'Defaults: FP8 dense 5 PFLOPS and 8 TB/s (NVIDIA, Blackwell).',
    },
  ],
  quiz: [
    {
      q: 'Which units deliver most of a Blackwell GPU’s AI (matrix-multiply) throughput?',
      options: ['CUDA cores', 'Tensor Cores', 'Memory controllers', 'NVSwitch chips'],
      answer: 1,
      why: 'Tensor Cores perform matrix-multiply-accumulate on tiles in low precision. CUDA cores handle general scalar work.',
    },
    {
      q: 'What joins the two dies of a Blackwell GPU?',
      options: ['PCIe Gen 6', 'NVLink through NVSwitch', 'NV-HBI, a 10 TB/s die-to-die interface', 'An InfiniBand cable'],
      answer: 2,
      why: 'NV-HBI is the on-package die-to-die link; it is fast enough that software sees one GPU.',
    },
    {
      q: 'A kernel performs 100 FLOP per byte it reads. The GPU’s ridge point is 625 FLOP/byte. What limits the kernel?',
      options: ['Compute (Tensor Cores)', 'Memory bandwidth', 'NVLink', 'Power supply'],
      answer: 1,
      why: 'Its arithmetic intensity is below the ridge point, so it waits on memory: performance ≈ bandwidth × intensity.',
    },
    {
      q: 'Per NVIDIA, what is the NVLink bandwidth per Blackwell GPU?',
      options: ['100 GB/s', '900 GB/s', '1.8 TB/s', '10 TB/s'],
      answer: 2,
      why: '18 links × 100 GB/s = 1.8 TB/s bidirectional (fifth-generation NVLink). 900 GB/s was Hopper; 10 TB/s is NV-HBI.',
    },
    {
      q: 'Where are the HBM stacks located?',
      options: ['On a separate memory card', 'On the same package, beside the GPU dies', 'In the CPU socket', 'In the rack PDU'],
      answer: 1,
      why: 'HBM stacks sit on the package next to the dies, linked through the interposer by a very wide, short interface.',
    },
  ],
  challenge: {
    title: 'Dissect the GPU',
    brief: 'In the GPU explorer, find and click these parts. Use SM close-up for the last two.',
    setup: [{ do: 'gpu' }],
    steps: [
      { label: 'An HBM3e stack', test: (c) => c.view.gpuSeen.includes('hbm') },
      { label: 'A memory controller', test: (c) => c.view.gpuSeen.includes('mem-controller') },
      { label: 'The NV-HBI die-to-die link', test: (c) => c.view.gpuSeen.includes('nv-hbi') },
      { label: 'The NVLink ports', test: (c) => c.view.gpuSeen.includes('nvlink-port') },
      { label: 'The power delivery (VRMs)', test: (c) => c.view.gpuSeen.includes('gpu-vrm') },
      { label: 'A Tensor Core (SM close-up)', test: (c) => c.view.gpuSeen.includes('tensor-core') },
      { label: 'The CUDA cores (SM close-up)', test: (c) => c.view.gpuSeen.includes('cuda-core') },
    ],
    hint: 'Labels help; the explorer counts “parts found” in its header. Steps tick in order, but parts you found earlier still count.',
    debrief: 'Data path: HBM → memory controllers → L2 → SM → Tensor Cores. Communication path: NV-HBI inside the package, NVLink between GPUs, NICs between servers.',
    solution: { phases: [], views: [{ gpuSeen: ['hbm', 'mem-controller', 'nv-hbi', 'nvlink-port', 'gpu-vrm', 'tensor-core', 'cuda-core'] }] },
  },
  assignment: {
    brief: 'You serve a 70-billion-parameter model in FP8 (1 byte per parameter) on one GPU with 8 TB/s of HBM bandwidth, one request at a time.',
    given: ['Weights: 70 × 10⁹ parameters × 1 byte', 'HBM bandwidth: 8 TB/s', 'Assume every weight is read once per generated token; ignore the KV cache'],
    ask: 'What is the upper bound on tokens per second?',
    unit: 'tokens/s',
    answer: 8000 / 70,
    tol: 3,
    solution: ['Bytes per token = 70 GB.', 'tokens/s ≤ 8,000 GB/s ÷ 70 GB = 114 tokens/s.', 'Batching many requests reuses each weight read, which is why servers batch.'],
    reflect: 'What would change if you used NVFP4 weights instead of FP8? What other data must be read per token in practice?',
  },
}

const SYS200 = SYSTEMS['hgx-b200']
const SYS300 = SYSTEMS['hgx-b300']

export const M3: Module = {
  id: 'm3',
  n: 3,
  title: 'NVIDIA B200 and B300 server architecture',
  minutes: 30,
  objectives: [
    'Identify the main subsystems of an 8-GPU HGX server.',
    'Compare B200 and B300 systems using datasheet values.',
    'Explain why B200 and B300 GPUs are not mixed inside one HGX server.',
    'Distinguish NVIDIA DGX reference systems from OEM liquid-cooled HGX servers.',
  ],
  lesson: [
    {
      h: 'Inside an 8-GPU server',
      p: [
        'An HGX server combines an HGX baseboard (8 SXM GPUs plus NVSwitch chips) with a host board (two CPUs, DDR5 memory, PCIe switches), network adapters, NVMe storage, power supplies and fans. In a liquid-cooled design, cold plates and internal tubing connect to the rack manifold through quick-disconnects.',
        'Two networks leave the server: the compute fabric (one NIC per GPU) and a frontend / management network.',
      ],
    },
    {
      h: 'B200 vs B300 at system level (NVIDIA DGX datasheets)',
      p: [
        'Total GPU memory: DGX B200 1,440 GB (180 GB per GPU); DGX B300 2.1 TB. Compute NICs: 8 × ConnectX-7 (up to 400 Gb/s) vs 8 × ConnectX-8 (up to 800 Gb/s). Dense FP4: 72 vs 108 PFLOPS per system. Host CPUs: 2 × Xeon Platinum 8570 vs 2 × Xeon 6776P.',
        `System power, DGX reference: about 14.3 kW (B200) and 14–15 kW (B300). This simulator budgets ${SYS200.maxPowerKw.value} and ${SYS300.maxPowerKw.value} per server and ${SYS200.gpuTdpW.value} / ${SYS300.gpuTdpW.value} per GPU.`,
      ],
    },
    {
      h: 'Why not mix B200 and B300 in one server?',
      p: [
        'The HGX baseboard is designed, validated and shipped as a unit: GPUs, NVSwitch, firmware, power delivery and cooling are qualified together, and NVLink connects identical GPUs. A server with some B200 and some B300 GPUs is not a standard configuration and would need OEM validation.',
        'What is normal is separate B200 servers and B300 servers in the same rack. They share rack power, rack manifold flow and network ports, but each server is homogeneous. Racks B04 in pod 1 and A05 in pod 2 show that here.',
      ],
    },
    {
      h: 'DGX vs OEM HGX liquid-cooled systems',
      p: [
        'DGX B200 and DGX B300 are NVIDIA’s air-cooled 10U reference systems. Liquid-cooled 8-GPU servers come from OEMs, typically 4U, with their own PSU, cooling and layout choices.',
        `Example used by the electrical model: ${SYS200.psu.value} (${SYS200.psu.source}). The DGX B200 itself uses 6 × 3.3 kW PSUs, 5+1 redundant. Always design with the datasheet of the exact server you buy.`,
      ],
    },
  ],
  examples: [
    {
      title: 'Memory capacity drives server count',
      text: 'A model that needs 1.8 TB of HBM for weights and cache fits in one DGX B300 (2.1 TB listed) but needs two DGX B200 systems (1.44 TB each), which then also need fabric bandwidth between them.',
    },
    {
      title: 'PSU redundancy is a power budget',
      text: 'With 4 PSUs split 2 + 2 across feeds A and B, losing a feed leaves two 6.6 kW PSUs (about 14.5 kW input). That covers a 14.3 kW server, but a 15 kW server must cap its GPUs. The fault lab’s UPS and PSU faults show exactly that.',
    },
    {
      title: 'Same rack, separate servers',
      text: 'Operators often add newer servers to existing rows as rack power and cooling allow. Each server stays homogeneous; the rack, not the server, is what is shared.',
    },
  ],
  demos: [
    {
      title: 'Open a B200 server',
      text: 'Pulls out an HGX B200 server in pod 1 and opens the chassis.',
      acts: [{ do: 'pull', item: 'P1-A01-S1' }, { do: 'chassis' }, { do: 'inspect', key: 'hgx-baseboard', ctx: 'P1-A01 · baseboard' }],
      observe: ['Eight SXM modules with cold plates on the baseboard; NVSwitch between them.', 'Two CPUs with their own cold plates and DIMMs.', 'NICs at the rear; PSUs A and B with status lamps.'],
    },
    {
      title: 'Open a B300 server',
      text: 'Same view for a B300 server in pod 2. Click a PSU to see live input power and how many PSUs share the load.',
      acts: [{ do: 'pull', item: 'P2-A02-S1' }, { do: 'chassis' }, { do: 'inspect', key: 'nic', ctx: 'P2-A02 · NICs' }],
      observe: ['ConnectX-8 (800G) NICs instead of ConnectX-7 (400G).', 'Higher GPU power, same 4U DLC form factor in this simulator.'],
    },
  ],
  calcs: [
    {
      title: 'GPUs needed to hold a model',
      formula: 'GPUs = ⌈ parameters × bytes × (1 + overhead) ÷ HBM per GPU ⌉',
      inputs: [
        { id: 'p', label: 'Parameters', unit: 'billion', min: 1, max: 4000, step: 1, value: 405 },
        { id: 'b', label: 'Bytes per parameter', unit: 'B', min: 0.5, max: 4, step: 0.5, value: 1 },
        { id: 'o', label: 'KV cache / activations', unit: '%', min: 0, max: 200, step: 5, value: 20 },
        { id: 'h', label: 'HBM per GPU', unit: 'GB', min: 40, max: 400, step: 1, value: 180 },
      ],
      compute: (v) => {
        const need = v.p * v.b * (1 + v.o / 100)
        const n = Math.ceil(need / v.h)
        return { value: n, unit: 'GPUs', digits: 0, working: `${fx(need, 0)} GB ÷ ${v.h} GB = ${fx(need / v.h, 2)} → ${n} GPUs` }
      },
      note: 'Try 180 GB (DGX B200 per GPU) and 262 GB (DGX B300: 2.1 TB ÷ 8).',
    },
  ],
  quiz: [
    {
      q: 'Can B200 and B300 GPUs be installed together on one HGX baseboard?',
      options: [
        'Yes, NVLink adapts automatically',
        'Not as a standard configuration: the baseboard is validated as a homogeneous unit; anything else needs OEM validation',
        'Yes, if the cold plates match',
        'Only in the DGX version',
      ],
      answer: 1,
      why: 'HGX baseboards are validated with identical GPUs. Mixed generations in one rack as separate servers are fine.',
    },
    {
      q: 'Which compute NICs does the DGX B300 datasheet list?',
      options: ['8 × ConnectX-7, 400 Gb/s', '8 × ConnectX-8, up to 800 Gb/s', '2 × 100 GbE', 'NVLink only'],
      answer: 1,
      why: 'DGX B300 lists 8 × ConnectX-8 (up to 800 Gb/s); DGX B200 lists 8 × ConnectX-7 (up to 400 Gb/s).',
    },
    {
      q: 'DGX B200 and DGX B300 are…',
      options: ['Liquid-cooled 4U servers', 'Air-cooled 10U NVIDIA reference systems', 'Rack-scale NVL72 systems', 'CPU-only servers'],
      answer: 1,
      why: 'The DGX systems are air-cooled 10U. Liquid-cooled 4U HGX servers come from OEMs.',
    },
    {
      q: 'A server has 4 PSUs (2 on feed A, 2 on feed B). Feed A is lost. What happens?',
      options: ['The server always shuts down', 'It runs on the 2 feed-B PSUs; if their capacity is below the server’s demand, GPU power is capped', 'Nothing at all changes', 'The PSUs switch to feed A automatically'],
      answer: 1,
      why: 'Two PSUs on the remaining feed must carry the whole server. If they can’t, the BMC caps power.',
    },
    {
      q: 'Total GPU memory listed for DGX B200?',
      options: ['640 GB', '1,440 GB', '2.1 TB', '288 GB'],
      answer: 1,
      why: 'DGX B200: 1,440 GB HBM3e (180 GB per GPU). DGX B300 lists 2.1 TB.',
    },
  ],
  challenge: {
    title: 'Compare the two servers in 3D',
    brief: 'Open a B200 server, then a B300 server, and inspect the B300’s power supplies.',
    steps: [
      { label: 'Pull out a B200 server and open its chassis', test: (c) => itemType(c.view.pulledItemId) === 'hgx-b200' && c.view.chassisOpen },
      { label: 'Pull out a B300 server and open its chassis', test: (c) => itemType(c.view.pulledItemId) === 'hgx-b300' && c.view.chassisOpen },
      { label: 'Click the B300 server’s PSUs', test: (c) => itemType(c.view.pulledItemId) === 'hgx-b300' && c.view.inspectKey === 'psu' },
    ],
    hint: 'Pod 1 racks are B200, pod 2 racks are B300. The PSUs are at the rear of the open chassis, marked A and B.',
    debrief: 'The PSU card shows live input power, PSUs on line and load per PSU. In the fault lab you can fail PSUs and watch the power cap engage.',
    solution: { phases: [], views: [{ pulledItemId: 'P1-A01-S1', chassisOpen: true }, { pulledItemId: 'P2-A01-S1', chassisOpen: true }, { inspectKey: 'psu' }] },
  },
  assignment: {
    brief: 'You must hold a 405-billion-parameter model in FP8 (1 byte per parameter) plus 20 % for KV cache and activations, on B200 GPUs with 180 GB usable HBM each (DGX B200 datasheet).',
    given: ['405 × 10⁹ parameters × 1 byte', '+20 % overhead', '180 GB per GPU'],
    ask: 'What is the minimum number of B200 GPUs?',
    unit: 'GPUs',
    answer: 3,
    tol: 0,
    solution: ['Memory = 405 GB × 1.2 = 486 GB.', '486 ÷ 180 = 2.7 → round up to 3 GPUs.', 'In practice you would use a power of two (4) to split layers evenly.'],
    reflect: 'How many B300 GPUs would you need (288 GB max per NVIDIA)? Does that change whether the model fits in one server?',
  },
}

export const M4: Module = {
  id: 'm4',
  n: 4,
  title: 'AI server assembly and rack architecture',
  minutes: 30,
  objectives: [
    'Describe the anatomy of a liquid-cooled 48U AI rack.',
    'List the budgets a rack must satisfy: space, power, cooling, weight, network.',
    'Size a rack power circuit for 2N operation.',
    'Explain the installation and verification sequence for a DLC server.',
  ],
  lesson: [
    {
      h: 'Rack anatomy',
      p: [
        'This hall uses 600 × 1200 mm, 48U racks. Servers face the cold aisle; at the rear are the coolant supply and return manifolds and two zero-U rack PDUs (feeds A and B). The top holds a frontend ToR switch and an out-of-band management switch.',
        'Eight 4U HGX servers use 32U; the remaining space is not automatically usable. Power and cooling, not U space, normally limit an AI rack.',
      ],
    },
    {
      h: 'Five budgets',
      p: [
        'Power: the sum of server maximum powers must stay within the rack rating and within what one feed can carry (2N).',
        'Cooling: liquid heat ÷ (ρ·cp·ΔT) gives the manifold flow; residual air heat must be handled by the room. Weight: fully loaded DLC racks plus coolant can exceed the floor rating. Network: ports and optics per GPU. Space: U and depth (DLC hoses and QDs need rear clearance).',
      ],
    },
    {
      h: 'Installing a DLC server',
      p: [
        'Typical sequence: install rails → slide in the server → connect the coolant quick-disconnects (supply and return) → check for leaks and vent air → connect power cords to PDU A and PDU B → connect the network → power on, check telemetry (temperatures, flow, PSU status) → burn-in under load.',
        'Air trapped in cold plates (poor venting) and QDs that are not fully latched are common commissioning faults. Both show up as one hot server among cool neighbours (fault lab, faults 2 and 4).',
      ],
    },
    {
      h: 'Power inside the rack',
      p: [
        'Each rack PDU is fed by its own circuit. In 2N either circuit must be able to carry the entire rack, so each normally runs at no more than half its rating.',
        'Three-phase power: P = √3 · V_LL · I · PF. Continuous loads are usually limited to 80 % of a breaker’s rating unless it is rated for 100 % continuous duty.',
      ],
    },
  ],
  examples: [
    {
      title: 'Mixed rack, homogeneous servers',
      text: 'Rack A05 in pod 2 holds four B200 and four B300 servers. Each server is homogeneous; the rack’s power and manifold flow are shared. Its budget sums both types.',
    },
    {
      title: 'Floor loading',
      text: 'A fully loaded liquid-cooled AI rack with coolant can exceed 1,500 kg. Check slab ratings and point loads before deciding where heavy racks go.',
    },
    {
      title: 'Free U space is not free capacity',
      text: 'The fault lab’s “excessive rack power” fault adds two servers in the empty U35–U42 space: the rack exceeds its 140 kW rating even though it physically fits.',
    },
  ],
  demos: [
    {
      title: 'Open a mixed rack',
      text: 'Selects rack A05 in pod 2, which holds both B200 and B300 servers, and opens its rack budget.',
      acts: [{ do: 'rack', id: 'P2-A05' }],
      observe: ['The inspector’s rack budget adds up GPUs, power, liquid and air heat, and flow.', 'Change the coolant ΔT slider and watch the flow requirement change.'],
    },
    {
      title: 'Rack power and coolant at the rear',
      text: 'Flies to the rear of a rack in pod 1. Click the rack PDUs (A and B) and the supply/return manifolds.',
      acts: [{ do: 'rack', id: 'P1-A03' }, { do: 'fly', pos: [-1.6, 1.8, -6.6], target: [-1.2, 1.1, -4.2] }, { do: 'inspect', key: 'rack-pdu', ctx: 'Rack A03' }],
      observe: ['Each PDU shows its live kW and current.', 'Manifolds show supply and return temperatures and flow.'],
    },
  ],
  calcs: [
    {
      title: 'Three-phase circuit capacity',
      formula: 'P = √3 · V_LL · I · PF · derating',
      inputs: [
        { id: 'v', label: 'Line voltage', unit: 'V', min: 200, max: 480, step: 5, value: 415 },
        { id: 'i', label: 'Breaker rating', unit: 'A', min: 16, max: 400, step: 1, value: 125 },
        { id: 'pf', label: 'Power factor', unit: '', min: 0.8, max: 1, step: 0.01, value: 0.98 },
        { id: 'd', label: 'Continuous derating', unit: '%', min: 50, max: 100, step: 5, value: 80 },
      ],
      compute: (v) => {
        const kw = (Math.sqrt(3) * v.v * v.i * v.pf * (v.d / 100)) / 1000
        return { value: kw, unit: 'kW', digits: 1, working: `√3 × ${v.v} × ${v.i} × ${v.pf} × ${v.d / 100} = ${fx(kw, 1)} kW` }
      },
      note: 'In 2N each feed must carry the whole rack, so this is also the rack limit.',
    },
  ],
  quiz: [
    {
      q: 'In a 2N rack power design with feeds A and B, each feed circuit must be able to carry…',
      options: ['Half of the rack load', 'The full rack load', 'A quarter of the rack load', 'Only the GPUs'],
      answer: 1,
      why: 'If one feed fails, the other carries everything. So each circuit is sized for the full rack.',
    },
    {
      q: 'What usually limits how many HGX servers go in an AI rack?',
      options: ['U space', 'Power and cooling budgets', 'Paint colour', 'The number of rack doors'],
      answer: 1,
      why: 'Eight 4U servers fill only 32U, but already draw over 110 kW. Power and heat run out long before space.',
    },
    {
      q: 'A newly installed DLC server runs 20 K hotter than its neighbours at the same load. Which commissioning error is a likely cause?',
      options: ['Wrong rack colour', 'Air trapped in the cold plate or a QD not fully latched', 'Too much network bandwidth', 'The PDU is on feed B'],
      answer: 1,
      why: 'Both restrict coolant contact or flow to that server only.',
    },
    {
      q: 'Separate B200 and B300 servers in one rack…',
      options: ['Are forbidden', 'Are fine; the rack budgets must include both', 'Require one shared HGX baseboard', 'Need NVLink between the servers'],
      answer: 1,
      why: 'Mixing at rack level is normal; mixing inside one HGX server is not a standard configuration.',
    },
    {
      q: 'Three-phase power at 415 V, 100 A, PF 1.0 is about…',
      options: ['41.5 kW', '71.9 kW', '124.5 kW', '7.2 kW'],
      answer: 1,
      why: '√3 × 415 × 100 = 71.9 kW.',
    },
  ],
  challenge: {
    title: 'Find the mixed rack in pod 2',
    brief: 'Locate the rack in pod 2 that contains both server types, open it, and pull out one of its B200 servers.',
    steps: [
      { label: 'Select the mixed rack in pod 2', test: (c) => rackOf(c.view.selectedRackId)?.kind === 'mixed' && rackOf(c.view.selectedRackId)?.pod === 2 },
      { label: 'Pull out one of its B200 servers', test: (c) => rackOf(c.view.selectedRackId)?.kind === 'mixed' && itemType(c.view.pulledItemId) === 'hgx-b200' },
    ],
    hint: 'Pod 2 is the B300 pod. Look for a rack with gold (B300) and teal (B200) server faces, or check the rack list in each rack’s inspector.',
    debrief: 'The B200 servers in this rack are each homogeneous 8 × B200; the rack budget simply adds them to the B300 servers.',
    solution: { phases: [], views: [{ selectedRackId: 'P2-A05', pulledItemId: 'P2-A05-S1' }] },
  },
  assignment: {
    brief: 'Each rack is fed by two 3-phase circuits (A and B), 415 V line-to-line, 125 A breakers, PF 0.98, limited to 80 % for continuous load.',
    given: ['V = 415 V, I = 125 A, PF = 0.98, derating 0.8', '2N: either circuit must carry the whole rack'],
    ask: 'What is the maximum rack power?',
    unit: 'kW',
    answer: (Math.sqrt(3) * 415 * 125 * 0.98 * 0.8) / 1000,
    tol: 0.5,
    solution: ['P = √3 × 415 × 125 × 0.98 × 0.8 = 70.4 kW.', 'Because of 2N, that single-circuit value is the rack limit, not double it.', 'A 120 kW AI rack would need larger circuits or more of them per feed.'],
    reflect: 'This hall’s busway tap-offs feed racks of about 115–121 kW. What circuit rating per feed would you specify?',
  },
}

export const M5: Module = {
  id: 'm5',
  n: 5,
  title: 'Direct liquid cooling fundamentals',
  minutes: 35,
  objectives: [
    'Apply Q = ṁ·cp·ΔT to size coolant flow.',
    'Describe the TCS and FWS loops and what the CDU does between them.',
    'Explain how GPU case temperature depends on coolant temperature, flow and cold-plate resistance.',
    'Compare water and propylene-glycol coolants.',
  ],
  lesson: [
    {
      h: 'Why liquid works',
      p: [
        'Heat carried by a fluid: Q = ṁ·cp·ΔT. Per unit volume, water holds about 4.2 MJ/(m³·K) and air about 1.2 kJ/(m³·K): roughly 3,500 times more. A small pipe of water replaces a very large airflow.',
        'Example: 96 kW of liquid heat at ΔT = 10 K with PG25 needs about 144 L/min. Carrying the same heat with air at ΔT = 10 K would need about 8 m³/s.',
      ],
    },
    {
      h: 'Two loops and a CDU',
      p: [
        'The technology cooling system (TCS) is a clean, closed loop that runs through the servers. The facility water system (FWS) carries heat to the roof plant. The CDU separates them with a plate heat exchanger and pumps the TCS loop.',
        'Separation protects the cold plates’ fine channels from facility water quality and lets each loop run at its own pressure and chemistry.',
      ],
    },
    {
      h: 'Cold plates and GPU temperature',
      p: [
        'GPU case temperature ≈ local coolant temperature + P_gpu × R_th. R_th (K/W) is the cold plate plus thermal interface resistance; it falls as flow rises, roughly ∝ flow^−0.8.',
        'So GPU temperature rises with supply temperature, with the coolant’s own temperature rise across the server, and with lower flow per GPU.',
      ],
    },
    {
      h: 'Heat capture',
      p: [
        'Cold plates capture most but not all of the heat (this simulator assumes 80 %). DIMMs, NICs, PSUs and fans still reject heat to air, so a DLC hall still needs some air cooling.',
      ],
    },
    {
      h: 'Coolant choice and warm-water cooling',
      p: [
        'Treated water has the best heat capacity. PG25 (25 % propylene glycol) protects against freezing and microbial growth but has lower cp and higher viscosity, so it needs more flow and pump power for the same heat.',
        'Higher supply temperatures (ASHRAE W32, W40, W45 facility-water classes) let dry coolers reject heat without compressors for more of the year. The cost: GPUs run warmer, so the margin to throttling shrinks.',
      ],
    },
  ],
  examples: [
    { title: 'One server, in numbers', text: 'A 15 kW server with 80 % heat capture puts 12 kW into its coolant. At ΔT = 10 K with PG25 that is about 18 L/min through the server.' },
    { title: 'Warm water saves energy', text: 'Raise the facility-water setpoint from 18 °C to 30 °C and dry coolers can carry the load on far more days; the chillers (and their kilowatts) switch off. Module 12’s challenge uses this.' },
    { title: 'Glycol penalty', text: 'Switching from water to PG25 raises the flow needed by about 4 % for the same heat and ΔT, because ρ·cp drops from 4.16 to 4.01 MJ/(m³·K). The bigger penalty is viscosity, which raises pressure drop and pump power.' },
  ],
  demos: [
    {
      title: 'Load step',
      text: 'Starts at 50 % IT load, then steps to 100 %. Watch return temperature and GPU case temperature rise with thermal lag in the Cooling tab chart and the dashboard.',
      acts: [{ do: 'baseline' }, { do: 'cooling', p: { itLoadPct: 50 } }, { do: 'speed', x: 10 }, { do: 'dash', tab: 'overview' }],
      observe: ['After a minute, set IT load back to 100 % in the Cooling tab (or rerun this demo’s second half).', 'GPU temperature responds in seconds; the loop in tens of seconds.'],
    },
    {
      title: 'Water vs glycol',
      text: 'Switches the coolant to treated water. Compare the flow needed and the GPU temperatures with PG25.',
      acts: [{ do: 'baseline' }, { do: 'cooling', p: { fluidId: 'water' } }, { do: 'dash', tab: 'rows' }],
      observe: ['Rows tab: flow needed for 10 K falls slightly.', 'Set Coolant back to PG25 in the Cooling tab.'],
    },
  ],
  calcs: [
    {
      title: 'Coolant flow for a heat load',
      formula: 'V̇ = Q / (ρ · cp · ΔT) × 60 000  [L/min]',
      inputs: [
        { id: 'q', label: 'Liquid heat', unit: 'kW', min: 1, max: 2000, step: 1, value: 96 },
        { id: 'dt', label: 'ΔT', unit: 'K', min: 2, max: 20, step: 0.5, value: 10 },
        { id: 'rho', label: 'Density ρ', unit: 'kg/m³', min: 900, max: 1100, step: 5, value: PG.rho },
        { id: 'cp', label: 'Specific heat cp', unit: 'J/(kg·K)', min: 3000, max: 4300, step: 10, value: PG.cp },
      ],
      compute: (v) => {
        const lpm = ((v.q * 1000) / (v.rho * v.cp * v.dt)) * 60000
        return { value: lpm, unit: 'L/min', digits: 1, working: `${v.q * 1000} W / (${v.rho} × ${v.cp} × ${v.dt}) × 60 000 = ${fx(lpm, 1)} L/min` }
      },
      note: `Defaults: PG25 (${PG.rho} kg/m³, ${PG.cp} J/(kg·K)). Water: ${FLUIDS.water.rho} kg/m³, ${FLUIDS.water.cp} J/(kg·K).`,
    },
  ],
  quiz: [
    {
      q: 'Heat load doubles while flow stays the same. What happens to the coolant ΔT?',
      options: ['Halves', 'Stays the same', 'Doubles', 'Quadruples'],
      answer: 2,
      why: 'ΔT = Q / (ṁ·cp): proportional to Q at fixed flow.',
    },
    {
      q: 'What does the CDU separate?',
      options: ['Feed A from feed B', 'The clean server (TCS) loop from the facility water (FWS) loop', 'Hot and cold aisles', 'GPUs from CPUs'],
      answer: 1,
      why: 'Its plate heat exchanger transfers heat between the two loops without mixing them.',
    },
    {
      q: 'Why does PG25 need more flow than water for the same heat and ΔT?',
      options: ['It is denser', 'Its volumetric heat capacity (ρ·cp) is lower', 'It boils at 30 °C', 'It is not used in data centres'],
      answer: 1,
      why: 'ρ·cp is about 4.01 MJ/(m³·K) for PG25 vs 4.16 for water.',
    },
    {
      q: 'GPU case ≈ T_coolant + P × R_th. Flow to a cold plate is reduced. What happens?',
      options: ['R_th falls and the GPU cools', 'R_th rises and the coolant heats more, so the GPU runs hotter', 'Nothing', 'Only the CPU is affected'],
      answer: 1,
      why: 'Lower flow raises R_th (∝ flow^−0.8) and the coolant’s temperature rise.',
    },
    {
      q: 'What is the main energy benefit of warmer facility water?',
      options: ['Faster GPUs', 'Dry coolers can reject the heat without compressors for more hours', 'Less IT power', 'Lower coolant viscosity is the only benefit'],
      answer: 1,
      why: 'The warmer the water, the more often outdoor air alone can cool it.',
    },
  ],
  challenge: {
    title: 'Cool the GPUs below 50 °C',
    brief: 'At 100 % IT load, bring the hottest GPU in the hall below 50 °C with every CDU holding its supply setpoint. Use the Cooling tab.',
    setup: [{ do: 'baseline' }],
    steps: [
      { label: 'IT load at 100 % or more', test: (c) => c.cp.itLoadPct >= 100 },
      { label: 'Hottest GPU below 50 °C', test: (c) => c.cp.itLoadPct >= 100 && gpuMax(c) < 50 },
      { label: '…with every CDU holding its setpoint and no throttling', test: (c) => c.cp.itLoadPct >= 100 && gpuMax(c) < 50 && allHeld(c) && noThrottle(c) },
    ],
    hint: 'The TCS supply cannot be colder than the facility water plus the CDU approach (about 3 K). Lower both setpoints, or add flow. Use 10× speed and wait for temperatures to settle.',
    debrief: 'Colder coolant buys GPU margin but costs plant energy (chillers run more). Module 12 shows the opposite trade-off.',
    solution: { phases: [{ acts: [{ do: 'baseline' }, { do: 'cooling', p: { fwsSupplyC: 19, tcsSupplySetC: 23 } }], runS: 900 }] },
  },
  assignment: {
    brief: 'A rack puts 96 kW of heat into its cold plates. The design ΔT across the rack is 10 K and the coolant is PG25.',
    given: [`ρ = ${PG.rho} kg/m³, cp = ${PG.cp} J/(kg·K)`, 'Q = 96 kW, ΔT = 10 K'],
    ask: 'What coolant flow does the rack need?',
    unit: 'L/min',
    answer: flowLpmForHeat(96, 10, PG),
    tol: 2,
    solution: [`ṁ = Q / (cp·ΔT) = 96 000 / (${PG.cp} × 10) = ${fx(96000 / (PG.cp * 10), 3)} kg/s.`, `V̇ = ṁ / ρ × 60 000 = ${fx(flowLpmForHeat(96, 10, PG), 1)} L/min.`],
    reflect: 'What flow would the same rack need with treated water? What would happen to GPU temperatures if you designed for ΔT = 15 K instead?',
  },
}

export const M6: Module = {
  id: 'm6',
  n: 6,
  title: 'CDUs, pumps, manifolds and heat exchangers',
  minutes: 35,
  objectives: [
    'Find a pump’s operating point from pump and system curves.',
    'Apply the pump affinity laws.',
    'Explain heat-exchanger approach temperature and UA.',
    'Describe duty/standby failover and the CDU’s control loop.',
  ],
  lesson: [
    {
      h: 'Inside the CDU',
      p: [
        'A CDU holds a plate heat exchanger, two pumps (duty + standby, N+1), a strainer/filter, an expansion tank, a facility-water control valve, sensors (temperature, pressure, flow, level) and a controller.',
        'Open any CDU in the 3D view (click the white cabinet at a row end, then Open door) and click each part.',
      ],
    },
    {
      h: 'Pump curve meets system curve',
      p: [
        'The pump curve gives head (pressure rise) against flow: highest at zero flow, falling as flow rises. The system curve gives the pressure drop the loop needs: Δp ≈ k·V̇² in turbulent flow. The loop runs where they cross: the operating point.',
        'A blocked strainer steepens the system curve (higher k): flow falls, pump head rises. Fault lab 3 shows this.',
      ],
    },
    {
      h: 'Affinity laws',
      p: [
        'For the same pump and system: flow ∝ speed, head ∝ speed², shaft power ∝ speed³. Running at 80 % speed gives 80 % flow at only 51 % of the power.',
        'That cube law is why variable-speed pumps (VFDs) save so much energy, and why running two pumps at part speed can beat one at full speed.',
      ],
    },
    {
      h: 'The heat exchanger',
      p: [
        'Approach temperature = TCS supply − FWS supply. A bigger (higher UA) exchanger gives a smaller approach. The effectiveness–NTU method relates them: NTU = UA / C_min.',
        'The controller holds the TCS supply setpoint by opening the FWS valve. If the valve is fully open and the setpoint is still lost, look for fouling, warm facility water or low FWS flow (fault lab 5 and 6).',
      ],
    },
    {
      h: 'Manifolds, balancing and failover',
      p: [
        'Supply and return manifolds distribute flow to racks and servers. Balancing (by design or valves) makes each server get flow in proportion to its heat.',
        'When the duty pump trips, flow coasts down while the controller detects the fault, then the standby starts. GPU temperatures spike during the gap; the gap must be short relative to the GPUs’ thermal time constant (seconds).',
      ],
    },
  ],
  examples: [
    { title: 'Energy from slowing pumps', text: 'A 12 kW pump slowed to 80 % speed draws about 12 × 0.8³ = 6.1 kW. If the loop still has enough flow, that saves ~50 MWh a year per pump.' },
    { title: 'Approach temperature decides warm-water cooling', text: 'With a 3 K approach, a 30 °C TCS supply needs facility water at 27 °C or colder. Halve the approach (bigger HX) and 28.5 °C water works, giving more free-cooling hours.' },
    { title: 'Failover gap', text: 'In this simulator the standby pump starts 5 s after the trip. GPU case temperature jumps several kelvin in that gap; try it in the demo.' },
  ],
  demos: [
    {
      title: 'Open a CDU',
      text: 'Opens CDU-P1A. Click the heat exchanger, pumps, filter, expansion tank and valve; the CDU card shows the live pump operating point.',
      acts: [{ do: 'baseline' }, { do: 'cdu', id: 'CDU-P1A', open: true }, { do: 'inspect', key: 'cdu-hx', ctx: 'CDU-P1A' }],
      observe: ['Pump curve, system curve and the operating point on the CDU card.', 'Valve position and approach temperature.'],
    },
    {
      title: 'Duty pump trip and failover',
      text: 'Trips pump A of CDU-P1A at 10× speed. Watch flow drop, the standby start after 5 s, and the GPU temperature spike.',
      acts: [{ do: 'baseline' }, { do: 'cdu', id: 'CDU-P1A' }, { do: 'speed', x: 10 }, { do: 'faults', p: { pumpTrip: { '1A': [true, false] } } }],
      observe: ['Cooling tab chart: flow dip and recovery.', 'Alarm: pump A failed, warning only because B runs.', 'Clear it in the Fault lab or with a baseline demo.'],
    },
  ],
  calcs: [
    {
      title: 'Pump affinity laws',
      formula: 'V̇₂ = V̇₁·(n₂/n₁) · Δp₂ = Δp₁·(n₂/n₁)² · P₂ = P₁·(n₂/n₁)³',
      inputs: [
        { id: 'q', label: 'Flow at 100 %', unit: 'L/min', min: 100, max: 5000, step: 10, value: 1500 },
        { id: 'h', label: 'Head at 100 %', unit: 'bar', min: 0.5, max: 6, step: 0.1, value: 2 },
        { id: 'p', label: 'Power at 100 %', unit: 'kW', min: 1, max: 100, step: 0.5, value: 12 },
        { id: 's', label: 'New speed', unit: '%', min: 20, max: 110, step: 1, value: 80 },
      ],
      compute: (v) => {
        const r = v.s / 100
        const pw = v.p * r ** 3
        return { value: pw, unit: 'kW', digits: 2, working: `flow ${fx(v.q * r, 0)} L/min · head ${fx(v.h * r * r, 2)} bar · power ${v.p} × ${r}³ = ${fx(pw, 2)} kW` }
      },
    },
  ],
  quiz: [
    {
      q: 'A pump runs at half speed in the same system. Its shaft power becomes about…',
      options: ['50 %', '25 %', '12.5 %', 'unchanged'],
      answer: 2,
      why: 'Power ∝ speed³ → 0.5³ = 0.125.',
    },
    {
      q: 'The strainer in a CDU clogs. Which pair of changes do you expect?',
      options: ['Flow up, head down', 'Flow down, pump head up', 'Both up', 'No change'],
      answer: 1,
      why: 'The system curve steepens, so the operating point moves left (less flow) and up (more head).',
    },
    {
      q: 'Approach temperature of a CDU heat exchanger is…',
      options: ['TCS return − TCS supply', 'TCS supply − FWS supply', 'FWS return − FWS supply', 'GPU case − TCS supply'],
      answer: 1,
      why: 'It is how close the cooled stream gets to the cooling water temperature.',
    },
    {
      q: 'The FWS valve is 100 % open and the TCS supply is still above setpoint. Which is NOT a likely cause?',
      options: ['Fouled heat exchanger', 'Facility water too warm', 'Low FWS flow', 'IT load has dropped to zero'],
      answer: 3,
      why: 'Less load would make it easier to hold setpoint, not harder.',
    },
    {
      q: 'Why does the standby pump start only after a short delay?',
      options: ['To save energy', 'The controller must detect the duty pump’s failure first; the delay is the detection and start time', 'Pumps cannot start in under a minute', 'It is a design error'],
      answer: 1,
      why: 'Detection plus start-up takes seconds; during that gap flow coasts down and GPUs heat.',
    },
  ],
  challenge: {
    title: 'Prove N+1 pumps work',
    brief: 'Trip the duty pump (A) on CDU-P1A using the Fault lab, then show that the standby carries the loop with no GPU throttling.',
    setup: [{ do: 'baseline' }],
    steps: [
      { label: 'Pump A of CDU-P1A tripped', test: (c) => !!c.f.pumpTrip['1A']?.[0] },
      { label: 'Standby pump B running', test: (c) => !!c.f.pumpTrip['1A']?.[0] && !!row(c, '1A')?.pumps[1].running },
      {
        label: 'Row 1A flow back within 5 % of row 1B, no GPU throttling',
        test: (c) => {
          const a = row(c, '1A')
          const b = row(c, '1B')
          return !!c.f.pumpTrip['1A']?.[0] && !!a && !!b && a.flowLpm > b.flowLpm * 0.95 && noThrottle(c)
        },
      },
    ],
    hint: 'Fault lab → 1 Cooling pump failure → CDU row 1A, Pump A → Trip. Watch the Cooling tab at 10× speed.',
    debrief: 'N+1 worked, but redundancy is now gone. A second failure in that CDU would stop the row. Repair promptly.',
    solution: { phases: [{ acts: [{ do: 'baseline' }, { do: 'faults', p: { pumpTrip: { '1A': [true, false] } } }], runS: 60 }] },
  },
  assignment: {
    brief: 'A CDU pump delivers 1,500 L/min at 2.0 bar and draws 12 kW of shaft power at 100 % speed. You slow it to 80 % speed in the same system.',
    given: ['P₁ = 12 kW at n₁ = 100 %', 'n₂ = 80 %'],
    ask: 'What shaft power does it draw at 80 % speed?',
    unit: 'kW',
    answer: 12 * 0.8 ** 3,
    tol: 0.1,
    solution: ['P₂ = P₁ × (n₂/n₁)³ = 12 × 0.8³ = 12 × 0.512 = 6.14 kW.', 'Flow falls to 1,200 L/min and head to 1.28 bar.'],
    reflect: 'Would the GPUs still be adequately cooled at 1,200 L/min? Which simulator readings would you check?',
  },
}

export const MODULES_A = [M1, M2, M3, M4, M5, M6]
