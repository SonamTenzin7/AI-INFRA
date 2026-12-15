/**
 * Stage 9 · design project data model.
 *
 * A design fits the hall shell this simulator models: two pods × two rows, up to eight rack
 * positions per row, one in-row CDU per row, a 2N electrical chain with 5 MVA transformers and
 * 5 MW generators per side, and one facility-water plant. Within that shell the learner chooses
 * rack builds, the CDU size and settings, the heat-rejection plant and the electrical sizing.
 */
import { RACKS_PER_ROW, ROW_KEYS_ALL, MAX_SERVERS_PER_RACK, type HallSpec, type RowKey } from '../data/layout'
import { DEFAULT_COOLING, type CoolingParams } from '../sim/cooling'
import { DEFAULT_ELEC, type ElecParams } from '../sim/power'

export interface RackTemplate {
  id: string
  name: string
  b200: number
  b300: number
}

export type DesignCooling = Pick<
  CoolingParams,
  'fluidId' | 'cduCapacityKw' | 'tcsSupplySetC' | 'fwsSupplyC' | 'pumpSpeedPct' | 'runBoth' | 'dryUaKwK' | 'chillers' | 'chillerKw'
>
export type DesignElec = Pick<ElecParams, 'upsModules' | 'batteryKwh' | 'buswayRatingA' | 'pumpsOnUps' | 'upsMode'>

export interface FacilityDesign {
  name: string
  author: string
  templates: RackTemplate[]
  /** template id for each rack position used in the row (filled from the CDU end) */
  rows: Record<RowKey, string[]>
  cooling: DesignCooling
  elec: DesignElec
  notes: string
}

/** The client brief. Requirement values are the challenge's, not industry standards. */
export const BRIEF = {
  title: 'Liquid-cooled AI facility with a mixed B200 / B300 fleet',
  text: [
    'A research organisation is consolidating two GPU fleets into this hall: existing HGX B200 servers (inference and fine-tuning) and new HGX B300 servers (training). Every server is liquid-cooled with direct-to-chip cold plates.',
    'Design the rack builds, row layout, coolant loops, CDU capacity, facility heat rejection and electrical sizing. Then prove the design by simulation: normal operation, a design hot day with a chiller out of service, a CDU pump trip, the loss of one UPS side, and a utility outage.',
  ],
  minGpus: 1536,
  minEachType: 256,
  designAmbientC: 35,
  normalAmbientC: 18,
  pueMax: 1.2,
  batteryMinMin: 5,
  /** keep GPUs below the warning threshold in every required scenario */
  gpuLimitC: 75,
  shell: [
    '2 pods × 2 rows × up to 8 rack positions (48U, 600 × 1200 mm); one in-row CDU and one network rack per row',
    'Servers: liquid-cooled 4U OEM HGX B200 or HGX B300 8-GPU systems, up to 8 per rack (U3–U34); each server holds one GPU type only',
    'Electrical: 2N, two independent sides, each 11 kV utility → 5 MVA transformer → LV board + 5 MW generator (ATS) → modular UPS → one busway per row',
    'Facility water: dry-cooler bank with trim chillers serving all four CDUs; outdoor design day 35 °C',
  ],
}

export const CDU_SIZES = [600, 800, 1000, 1250, 1500, 2000]
export const BUSWAY_SIZES = [800, 1000, 1250, 1600, 2000, 2500]
export const DRY_UA_SIZES = [150, 200, 300, 400, 500, 600]
export const CHILLER_SIZES = [500, 1000, 1500, 2000, 2500]

const T_B200: RackTemplate = { id: 't1', name: 'B200 rack (8 × HGX B200)', b200: 8, b300: 0 }
const T_B300: RackTemplate = { id: 't2', name: 'B300 rack (8 × HGX B300)', b200: 0, b300: 8 }
const T_MIX: RackTemplate = { id: 't3', name: 'Mixed rack (4 × B200 + 4 × B300)', b200: 4, b300: 4 }

/** Starting point: the hall as built, with the simulator's default plant and electrical sizing. */
export const STARTER_DESIGN: FacilityDesign = {
  name: 'Mixed-fleet AI hall',
  author: '',
  templates: [T_B200, T_B300, T_MIX],
  rows: {
    '1A': Array(8).fill('t1'),
    '1B': ['t1', 't1', 't1', 't3', 't1', 't1', 't1', 't1'],
    '2A': ['t2', 't2', 't2', 't2', 't3', 't2', 't2', 't2'],
    '2B': Array(8).fill('t2'),
  },
  cooling: {
    fluidId: DEFAULT_COOLING.fluidId,
    cduCapacityKw: DEFAULT_COOLING.cduCapacityKw,
    tcsSupplySetC: DEFAULT_COOLING.tcsSupplySetC,
    fwsSupplyC: DEFAULT_COOLING.fwsSupplyC,
    pumpSpeedPct: DEFAULT_COOLING.pumpSpeedPct,
    runBoth: DEFAULT_COOLING.runBoth,
    dryUaKwK: DEFAULT_COOLING.dryUaKwK,
    chillers: DEFAULT_COOLING.chillers,
    chillerKw: DEFAULT_COOLING.chillerKw,
  },
  elec: {
    upsModules: DEFAULT_ELEC.upsModules,
    batteryKwh: DEFAULT_ELEC.batteryKwh,
    buswayRatingA: DEFAULT_ELEC.buswayRatingA,
    pumpsOnUps: DEFAULT_ELEC.pumpsOnUps,
    upsMode: DEFAULT_ELEC.upsMode,
  },
  notes: '',
}

export function templateOf(d: FacilityDesign, id: string) {
  return d.templates.find((t) => t.id === id)
}

/** Problems that stop a design from being built or simulated. */
export function designErrors(d: FacilityDesign): string[] {
  const e: string[] = []
  for (const t of d.templates) {
    const n = t.b200 + t.b300
    if (n < 1) e.push(`Rack build “${t.name}” has no servers`)
    if (n > MAX_SERVERS_PER_RACK) e.push(`Rack build “${t.name}” has ${n} servers; at most ${MAX_SERVERS_PER_RACK} 4U servers fit in U3–U34`)
  }
  for (const k of ROW_KEYS_ALL) {
    const row = d.rows[k]
    if (row.length < 1) e.push(`Row ${k} needs at least one rack (its CDU and busway are part of the shell)`)
    if (row.length > RACKS_PER_ROW) e.push(`Row ${k} has ${row.length} racks; the row has ${RACKS_PER_ROW} positions`)
    row.forEach((id, i) => {
      if (!templateOf(d, id)) e.push(`Row ${k} position ${i + 1} uses a rack build that no longer exists`)
    })
  }
  if (d.cooling.tcsSupplySetC <= d.cooling.fwsSupplyC) e.push('The TCS supply setpoint must be above the facility-water supply temperature (the CDU heat exchanger needs a positive approach)')
  return e
}

export function hallSpecOf(d: FacilityDesign): HallSpec {
  const out = {} as HallSpec
  for (const k of ROW_KEYS_ALL)
    out[k] = d.rows[k].map((id) => {
      const t = templateOf(d, id)
      return { b200: t?.b200 ?? 0, b300: t?.b300 ?? 0 }
    })
  return out
}

export function coolingOf(d: FacilityDesign, over: Partial<CoolingParams> = {}): CoolingParams {
  return { ...DEFAULT_COOLING, ...d.cooling, itLoadPct: 100, ambientC: BRIEF.normalAmbientC, ...over }
}

export function elecOf(d: FacilityDesign, over: Partial<ElecParams> = {}): ElecParams {
  return { ...DEFAULT_ELEC, ...d.elec, ...over }
}
