/**
 * GPU architecture explorer data (spec §3C).
 *
 * Chip-level figures come from NVIDIA's technical blog "Inside NVIDIA Blackwell Ultra: The Chip
 * Powering the AI Factory Era" (developer.nvidia.com, Aug 2025, updated Sep 2025), Table 2 and body
 * text. That page's tables say "Blackwell" and "Blackwell Ultra"; we map them to B200 and B300.
 * Where NVIDIA does not give a value for B200, we say so instead of filling it in.
 */
import type { KbEntry } from './knowledge'
import type { SpecStatus } from './hardware'

export const BW_BLOG = 'NVIDIA Technical Blog, "Inside NVIDIA Blackwell Ultra: The Chip Powering the AI Factory Era" (Aug 2025, updated Sep 2025)'

export interface ChipRow {
  label: string
  b200: string
  b300: string
  status: SpecStatus
  note?: string
}

export const CHIP_ROWS: ChipRow[] = [
  { label: 'Process · transistors', b200: 'TSMC 4NP · 208 B', b300: 'TSMC 4NP · 208 B', status: 'datasheet' },
  { label: 'Dies per GPU', b200: '2', b300: '2 (joined by NV-HBI, 10 TB/s)', status: 'datasheet', note: 'NV-HBI bandwidth is stated for Blackwell Ultra.' },
  { label: 'Streaming multiprocessors', b200: 'not stated by NVIDIA (this source)', b300: 'up to 160 (8 GPCs); varies by SKU', status: 'datasheet' },
  { label: 'Per SM', b200: 'not stated (this source)', b300: '128 CUDA cores · 4 Tensor Cores (5th gen) · 256 KB TMEM', status: 'datasheet' },
  { label: 'Tensor Cores', b200: '5th generation (count not stated)', b300: '640, 5th generation', status: 'datasheet' },
  { label: 'NVFP4 dense | sparse', b200: '10 | 20 PFLOPS', b300: '15 | 20 PFLOPS', status: 'datasheet' },
  { label: 'FP8 dense | sparse', b200: '5 | 10 PFLOPS', b300: '5 | 10 PFLOPS', status: 'datasheet' },
  { label: 'Attention (SFU EX2)', b200: '5 TeraExponentials/s', b300: '10.7 TeraExponentials/s', status: 'datasheet' },
  { label: 'Max HBM capacity', b200: '192 GB HBM3E', b300: '288 GB HBM3E', status: 'datasheet', note: 'DGX B200 lists 180 GB per GPU usable; capacity varies by SKU.' },
  {
    label: 'HBM stacks · interface',
    b200: 'not stated (this source)',
    b300: '12-Hi stacks · 16 × 512-bit controllers (8,192-bit)',
    status: 'datasheet',
    note: 'The blog text says "eight 12-Hi stacks"; its update note mentions 12 stacks. The model shows 8 stacks. Check the current NVIDIA technical brief.',
  },
  { label: 'Max HBM bandwidth', b200: '8 TB/s', b300: '8 TB/s', status: 'datasheet' },
  { label: 'NVLink (GPU–GPU)', b200: '1,800 GB/s', b300: '1,800 GB/s (18 links × 100 GB/s)', status: 'datasheet' },
  { label: 'Host interface', b200: 'PCIe Gen 6, 256 GB/s bidirectional', b300: 'PCIe Gen 6 ×16, 256 GB/s bidirectional', status: 'datasheet' },
  {
    label: 'Max power (TGP)',
    b200: 'up to 1,200 W',
    b300: 'up to 1,400 W',
    status: 'datasheet',
    note: 'Chip maximum. HGX systems are configured lower; this simulator uses 1,000 W / 1,100 W per GPU (reported HGX values).',
  },
]

/** Parts of the GPU explorer. Same five-field format as the main knowledge base. */
export const GPU_KB: Record<string, KbEntry> = {
  'gpu-die': {
    title: 'GPU die (Blackwell compute die)',
    category: 'GPU',
    what: 'One of the two reticle-sized silicon dies in a Blackwell GPU package. Each die holds half of the GPU: graphics processing clusters of streaming multiprocessors (SMs), L2 cache, memory controllers and NVLink/PCIe I/O. NVIDIA lists 208 billion transistors per GPU (both dies) on TSMC 4NP.',
    why: 'A single die cannot grow beyond the lithography reticle limit (about 26 × 33 mm, ~850 mm²). Two dies joined by a very fast link give more compute and memory interfaces than one die could.',
    interactions: 'Talks to the other die over NV-HBI. Its memory controllers drive the HBM stacks next to it. Its NVLink ports go to the NVSwitch chips, and PCIe goes to the host CPU and NICs.',
    engineering: [
      'Software sees one GPU; the two dies are kept cache-coherent in hardware.',
      'Die power density is very high, which is why the cold plate and its TIM matter so much.',
    ],
  },
  'gpu-sm': {
    title: 'Streaming multiprocessor (SM)',
    category: 'GPU',
    what: 'The repeating compute unit of the GPU. Blackwell Ultra has up to 160 SMs; NVIDIA lists 128 CUDA cores, 4 fifth-generation Tensor Cores and 256 KB of Tensor Memory (TMEM) per SM, plus register files, shared memory / L1 and special-function units.',
    why: 'Thousands of threads run in parallel across the SMs. Performance scales with how many SMs are kept busy, which depends on the workload and on data arriving from memory fast enough.',
    interactions: 'SMs share the L2 cache, which sits in front of the HBM memory controllers. Thread blocks are scheduled onto SMs by the GPU’s work distributor.',
    engineering: ['Available SM count varies by SKU (NVIDIA footnote). B200 SM count is not stated in the source used here.', 'Low SM occupancy is a common reason for poor real-world utilisation.'],
  },
  'cuda-core': {
    title: 'CUDA cores',
    category: 'GPU',
    what: 'Scalar arithmetic lanes in each SM that execute general-purpose instructions (FP32 and INT32 maths, address calculations, control flow) for groups of 32 threads called warps.',
    why: 'Everything that is not a large matrix multiply runs here: activation functions, normalisation, data movement, indexing and most classic HPC code.',
    interactions: 'They share each SM’s register file and shared memory with the Tensor Cores. Special-function units (exponentials, reciprocals) sit alongside them.',
    engineering: ['Blackwell Ultra: 128 CUDA cores per SM (NVIDIA). In AI training most FLOPS come from Tensor Cores, so CUDA-core FP32 numbers say little about AI throughput.'],
  },
  'tensor-core': {
    title: 'Tensor Cores (5th generation)',
    category: 'GPU',
    what: 'Matrix-multiply-accumulate units. Each one multiplies small tiles of matrices per clock, in low-precision formats such as FP8, FP6 and NVFP4, and accumulates in higher precision.',
    why: 'Neural-network layers are mostly matrix multiplies, so Tensor Cores deliver almost all of the GPU’s AI performance (NVIDIA: 15 PFLOPS dense NVFP4 for Blackwell Ultra, 10 for Blackwell).',
    interactions: 'Fed from Tensor Memory (TMEM) and shared memory in the SM, which are filled from L2 and HBM. Keeping them fed is the main job of the memory system.',
    engineering: [
      'Lower precision means more FLOPS and less memory traffic, but needs scaling techniques (such as NVFP4 micro-scaling) to keep accuracy.',
      'Tensor-Core-heavy work draws the most power; it drives GPU power toward TGP and so drives cooling load.',
    ],
  },
  hbm: {
    title: 'HBM3e memory stacks',
    category: 'GPU',
    what: 'High-bandwidth memory: stacks of DRAM dies bonded on top of each other and placed beside the GPU dies on the same package, connected by a very wide interface through a silicon interposer.',
    why: 'Large models need their weights and activations close to the compute. HBM gives about 8 TB/s per GPU on Blackwell; for many inference workloads this bandwidth, not FLOPS, sets the speed.',
    interactions: 'Each stack connects to memory controllers on the nearest die. Data flows HBM → L2 → SM shared memory / TMEM → Tensor Cores.',
    engineering: [
      'Capacity: 192 GB (Blackwell max) and 288 GB (Blackwell Ultra max) per NVIDIA; DGX B200 lists 180 GB per GPU.',
      'HBM has its own temperature limits and is cooled through the same cold plate as the dies.',
      'Memory-bound estimate: tokens/s ≈ bandwidth ÷ bytes read per token.',
    ],
  },
  'mem-controller': {
    title: 'Memory controllers',
    category: 'GPU',
    what: 'Logic on the die edges that schedules reads and writes to the HBM stacks, handles refresh and error correction. Blackwell Ultra: 16 × 512-bit controllers, 8,192 bits wide in total (NVIDIA).',
    why: 'The width of the memory interface times its data rate sets the bandwidth. A very wide, short interposer link is what lets HBM reach TB/s.',
    interactions: 'Between the L2 cache slices and the HBM stacks.',
    engineering: ['ECC on HBM is standard in data-centre GPUs; rising corrected-error counts are an early warning of a failing GPU.'],
  },
  'nv-hbi': {
    title: 'NV-HBI die-to-die interconnect',
    category: 'GPU',
    what: 'NVIDIA High-Bandwidth Interface: the link joining the two dies of a Blackwell GPU, 10 TB/s (NVIDIA, stated for Blackwell Ultra).',
    why: 'It is fast enough that software sees one GPU rather than two, with a single memory space.',
    interactions: 'Connects the L2 caches and on-chip networks of the two dies.',
    engineering: ['Compare with NVLink between GPUs (1.8 TB/s) and the NIC fabric between servers (400–800 Gb/s per NIC): bandwidth falls by roughly 10× at each step out from the die.'],
  },
  'nvlink-port': {
    title: 'NVLink ports (5th generation)',
    category: 'GPU',
    what: 'High-speed serial links on the GPU edge: 18 links × 100 GB/s = 1.8 TB/s bidirectional per GPU (NVIDIA).',
    why: 'They let the 8 GPUs of an HGX server, or 72 GPUs of an NVL72 rack, share data for tensor and expert parallelism much faster than PCIe.',
    interactions: 'In an HGX 8-GPU server every GPU’s links go to the NVSwitch chips on the baseboard, which connect all GPUs to each other.',
    engineering: ['NVLink stays inside the NVLink domain (server or NVL rack). Traffic beyond it goes over the InfiniBand or Ethernet NICs.'],
  },
  'gpu-vrm': {
    title: 'Power delivery (VRMs)',
    category: 'GPU',
    what: 'Voltage regulator modules on the SXM module: multiphase converters that step the board supply (tens of volts) down to the ≈1 V the dies need, at hundreds to over a thousand amps.',
    why: 'At ~1 V, 1,000 W means ~1,000 A. Fast, efficient regulation right next to the package is needed for stable clocks when load changes in microseconds.',
    interactions: 'Fed from the baseboard power planes, which come from the server PSUs. Their losses become heat that the cold plate or airflow must remove.',
    engineering: ['Chip TGP: up to 1,200 W (Blackwell) and 1,400 W (Blackwell Ultra) per NVIDIA; systems are configured lower.', 'Rapid GPU power swings propagate to PSUs, PDUs and UPS. Facilities now plan for fast AI load steps.'],
  },
  'gpu-substrate': {
    title: 'Package substrate and interposer',
    category: 'GPU',
    what: 'The layered base that holds the dies and HBM stacks and carries thousands of fine wires between them, then fans out to the pins of the SXM module.',
    why: 'The thousands of connections between die and HBM are only possible over very short distances on an interposer.',
    interactions: 'Dies and HBM on top; SXM module and VRMs below.',
    engineering: ['Advanced packaging capacity, not just die supply, has limited GPU output.'],
  },
}

/** Parts the learner should find in the GPU explorer (Module 2 challenge). */
export const GPU_PARTS = Object.keys(GPU_KB)
