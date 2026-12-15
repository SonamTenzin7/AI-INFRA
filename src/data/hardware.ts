/**
 * Hardware reference data.
 *
 * Rules:
 *  - `datasheet`  : value appears on an NVIDIA product page / datasheet / user guide.
 *  - `reported`   : public NVIDIA or OEM statement; confirm against the current datasheet revision.
 *  - `assumption` : educational value used by the simulator. Replace with your OEM's figure.
 *
 * DGX B200 / DGX B300 are NVIDIA reference systems and are AIR-COOLED 10U chassis.
 * The liquid-cooled 8-GPU servers shown in the simulator are OEM HGX-based systems
 * (typically 4U). Their exact power, PSU count and layout vary by OEM, so DGX values
 * are used only as a documented reference point.
 */

export type SpecStatus = 'datasheet' | 'reported' | 'assumption'

export interface SpecValue {
  value: string
  status: SpecStatus
  source: string
}

export interface SpecRow {
  label: string
  b200: SpecValue
  b300: SpecValue
}

const DGX_B200 = 'NVIDIA DGX B200 product page / datasheet (nvidia.com/data-center/dgx-b200)'
const DGX_B300 = 'NVIDIA DGX B300 product page (nvidia.com/data-center/dgx-b300) and DGX B300 User Guide'
const SIM = 'Simulator assumption — replace with OEM datasheet value'

export const SPEC_ROWS: SpecRow[] = [
  {
    label: 'GPUs per system',
    b200: { value: '8 × NVIDIA Blackwell (B200) SXM', status: 'datasheet', source: DGX_B200 },
    b300: { value: '8 × NVIDIA Blackwell Ultra (B300) SXM', status: 'datasheet', source: DGX_B300 },
  },
  {
    label: 'Total GPU memory',
    b200: { value: '1,440 GB HBM3e (180 GB/GPU)', status: 'datasheet', source: DGX_B200 },
    b300: { value: '2.1 TB HBM3e', status: 'datasheet', source: DGX_B300 + ' — note: 2.3 TB is often quoted elsewhere; NVIDIA lists 2.1 TB' },
  },
  {
    label: 'Total HBM bandwidth',
    b200: { value: '64 TB/s', status: 'datasheet', source: DGX_B200 },
    b300: { value: '62 TB/s', status: 'datasheet', source: DGX_B300 },
  },
  {
    label: 'FP4 Tensor (sparse | dense)',
    b200: { value: '144 | 72 PFLOPS', status: 'datasheet', source: DGX_B200 + ' (dense = ½ sparse)' },
    b300: { value: '144 | 108 PFLOPS', status: 'datasheet', source: DGX_B300 + ' (≈1.5× B200 dense FP4)' },
  },
  {
    label: 'GPU interconnect',
    b200: { value: '5th-gen NVLink, 2 × NVSwitch, 1.8 TB/s per GPU', status: 'datasheet', source: DGX_B200 },
    b300: { value: '5th-gen NVLink, 1.8 TB/s per GPU', status: 'reported', source: DGX_B300 },
  },
  {
    label: 'Compute network NICs',
    b200: { value: '8 × ConnectX-7 (up to 400 Gb/s)', status: 'datasheet', source: DGX_B200 },
    b300: { value: '8 × ConnectX-8 (up to 800 Gb/s)', status: 'datasheet', source: DGX_B300 },
  },
  {
    label: 'Host CPUs (DGX reference)',
    b200: { value: '2 × Intel Xeon Platinum 8570', status: 'datasheet', source: DGX_B200 },
    b300: { value: '2 × Intel Xeon 6776P', status: 'datasheet', source: DGX_B300 },
  },
  {
    label: 'System power (DGX reference, air-cooled)',
    b200: { value: '~14.3 kW max', status: 'datasheet', source: DGX_B200 },
    b300: { value: '~14 kW (user guide: 14.5 kW typ., 15 kW max)', status: 'datasheet', source: DGX_B300 },
  },
  {
    label: 'PSUs (DGX reference)',
    b200: { value: '6 × 3.3 kW, 5+1 redundant', status: 'datasheet', source: 'NVIDIA DGX B200 User Guide (introduction: power supplies)' },
    b300: { value: '12 PSUs, N+N redundant', status: 'datasheet', source: 'NVIDIA DGX B300 User Guide' },
  },
  {
    label: 'Form factor',
    b200: { value: 'DGX: 10U air-cooled · OEM DLC HGX: typically 4U', status: 'reported', source: DGX_B200 + '; OEM DLC product sheets' },
    b300: { value: 'DGX: 10U air-cooled · OEM DLC HGX: typically 4U', status: 'reported', source: DGX_B300 + '; OEM DLC product sheets' },
  },
]

/** Values the simulator calculates with. Each carries its provenance. */
export interface SystemModel {
  id: 'hgx-b200' | 'hgx-b300'
  name: string
  gpu: 'B200' | 'B300'
  gpus: number
  rackUnits: number
  /** Max system input power used for budgeting (kW). */
  maxPowerKw: SpecValue & { kw: number }
  /** Share of heat removed by cold plates (rest rejected to room air). */
  liquidFraction: SpecValue & { f: number }
  /** Per-GPU power used by the cold-plate model (W). */
  gpuTdpW: SpecValue & { w: number }
  psuCount: number
  cpus: number
  /** Per-CPU power used by the CPU cold-plate model (W). */
  cpuTdpW: SpecValue & { w: number }
  /** PSU arrangement used by the electrical model (OEM DLC server, not DGX). */
  psu: SpecValue & { ratingW: number; perFeed: number }
  accent: string
}

export const SYSTEMS: Record<'hgx-b200' | 'hgx-b300', SystemModel> = {
  'hgx-b200': {
    id: 'hgx-b200',
    name: 'HGX B200 8-GPU (DLC, OEM 4U)',
    gpu: 'B200',
    gpus: 8,
    rackUnits: 4,
    maxPowerKw: { kw: 14.3, value: '14.3 kW', status: 'reported', source: 'DGX B200 max power used as budget reference; DLC OEM systems differ — ' + SIM },
    liquidFraction: { f: 0.8, value: '80 %', status: 'assumption', source: SIM + ' (cold-plate DLC typically captures ~70–90 %)' },
    gpuTdpW: { w: 1000, value: '1,000 W', status: 'reported', source: 'HGX B200 max GPU TDP as publicly reported; configurable by OEM — verify for your system' },
    psuCount: 4,
    cpus: 2,
    cpuTdpW: { w: 350, value: '350 W', status: 'reported', source: 'Intel Xeon Platinum 8570 (DGX B200 reference CPU) TDP, Intel ARK. OEM DLC servers may use other CPUs; verify' },
    psu: {
      ratingW: 6600,
      perFeed: 2,
      value: '4 × 6,600 W Titanium, 2+2 (2 on feed A, 2 on feed B)',
      status: 'reported',
      source: 'Supermicro 4U liquid-cooled HGX B200 datasheets (e.g. AS-4126GS-NBR-LCC: 4 × 6600 W, 2+2 Titanium). One OEM example; verify for your server',
    },
    accent: '#3fb6a8',
  },
  'hgx-b300': {
    id: 'hgx-b300',
    name: 'HGX B300 8-GPU (DLC, OEM 4U)',
    gpu: 'B300',
    gpus: 8,
    rackUnits: 4,
    maxPowerKw: { kw: 15, value: '15 kW', status: 'reported', source: 'DGX B300 user-guide system max used as budget reference; DLC OEM systems differ — ' + SIM },
    liquidFraction: { f: 0.8, value: '80 %', status: 'assumption', source: SIM + ' (cold-plate DLC typically captures ~70–90 %)' },
    gpuTdpW: { w: 1100, value: '1,100 W', status: 'reported', source: 'HGX B300 GPU TDP as publicly reported; configurable by OEM — verify for your system' },
    psuCount: 4,
    cpus: 2,
    cpuTdpW: { w: 350, value: '350 W', status: 'reported', source: 'Intel Xeon 6776P (DGX B300 reference CPU) TDP, Intel ARK. OEM DLC servers may use other CPUs; verify' },
    psu: {
      ratingW: 6600,
      perFeed: 2,
      value: '4 × 6,600 W Titanium, 2+2 (assumed same as the B200 DLC example)',
      status: 'assumption',
      source: SIM + '. Assumed identical to the 4U DLC HGX B200 example; B300 DLC OEM PSU fits vary',
    },
    accent: '#d9a441',
  },
}

export const NETWORK_ITEMS = {
  'tor-switch': { name: '800G Ethernet leaf switch (frontend)', rackUnits: 1, powerKw: { kw: 0.8, status: 'assumption' as SpecStatus } },
  'mgmt-switch': { name: '1GbE/10GbE management switch (OOB)', rackUnits: 1, powerKw: { kw: 0.15, status: 'assumption' as SpecStatus } },
}

export const STATUS_LABEL: Record<SpecStatus, string> = {
  datasheet: 'Datasheet',
  reported: 'Verify',
  assumption: 'Assumption',
}
