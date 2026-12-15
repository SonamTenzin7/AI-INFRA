/**
 * Design calculations (spec §10 engineering calculation laboratory, applied to the design).
 * Everything is computed from the same models the live simulator runs, on the draft hall,
 * via `withLayout`. Values are SIMPLIFIED EDUCATIONAL MODELS, not OEM-certified calculations.
 */
import { SYSTEMS } from '../data/hardware'
import { ROW_KEYS_ALL, withLayout, type RowKey } from '../data/layout'
import { DEFAULT_ALARM_CFG } from '../sim/alarms'
import { flowLpmForHeat, FLUIDS } from '../sim/coolant'
import { ASSUME, cduDesign, computeCooling, operatingPoint, type CoolingState } from '../sim/cooling'
import { PWR, upsCapacityKw } from '../sim/power'
import { RACK_MANIFOLD_LPM, rackBudget, type RackBudget } from '../sim/rack'
import { makeWorld, worldGpuMax } from '../sim/world'
import { BRIEF, coolingOf, designErrors, elecOf, hallSpecOf, templateOf, type FacilityDesign, type RackTemplate } from './design'

export type CheckStatus = 'pass' | 'warn' | 'fail'
export interface Check {
  id: string
  group: 'Brief' | 'Rack' | 'Cooling' | 'Plant' | 'Electrical' | 'Efficiency'
  label: string
  value: string
  limit: string
  status: CheckStatus
  why: string
}

export interface RowBudget {
  key: RowKey
  racks: number
  b200Servers: number
  b300Servers: number
  gpus: number
  itKw: number
  liquidKw: number
  airKw: number
  cduUtilPct: number
  /** flow for the CDU's 10 K design ΔT at this row's heat */
  reqFlowLpm: number
  flowLpm: number
  deltaT: number
  setpointHeld: boolean
  dpBar: number
  pumpKw: number
  /** flow with one pump only (N+1 check) */
  onePumpLpm: number
  /** busway current per side, normal (both sides share) and with one side lost (2N) */
  busAmpsNormal: number
  busAmps2N: number
}

export interface Evaluation {
  errors: string[]
  templates: { t: RackTemplate; b: RackBudget; racks: number }[]
  rows: RowBudget[]
  totals: {
    racks: number
    b200Servers: number
    b300Servers: number
    b200Gpus: number
    b300Gpus: number
    gpus: number
    gpuKw: number
    itKw: number
    liquidKw: number
    airKw: number
    pumpKw: number
    mechKw: number
    lossKw: number
    facilityKw: number
    pue: number
    upsLoadKw2N: number
    upsCapKw: number
    batteryMin: number
    fwsFlowLpm: number
    fwsReturnC: number
    gpuMaxC: number
    pfp8DensePf: number
  }
  plant: { heatKw: number; dryDesignKw: number; dryNormalKw: number; chillerKw: number; chillerN1Kw: number; capN1DesignKw: number; marginKw: number }
  cdu: { designLpm: number; fwsMaxLpm: number; uaKwK: number }
  checks: Check[]
  steady: CoolingState | null
}

/** FP8 dense per GPU, PFLOPS — NVIDIA Blackwell Ultra technical blog, Table 2 (both 5 PF). */
const FP8_DENSE_PF = { 'hgx-b200': 5, 'hgx-b300': 5 }

const st = (bad: boolean, warn = false): CheckStatus => (bad ? 'fail' : warn ? 'warn' : 'pass')
const f0 = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 0 })
const f1 = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 })

export function evaluateDesign(d: FacilityDesign): Evaluation {
  const errors = designErrors(d)
  const cp = coolingOf(d)
  const ep = elecOf(d)
  const fluid = FLUIDS[cp.fluidId]
  const cdu = cduDesign(cp)
  const templates = d.templates.map((t) => ({
    t,
    b: rackBudget(
      [
        ...Array.from({ length: t.b200 }, (_, i) => ({ id: `b2-${i}`, type: 'hgx-b200' as const, u: 3 + 4 * i, height: 4 })),
        ...Array.from({ length: t.b300 }, (_, i) => ({ id: `b3-${i}`, type: 'hgx-b300' as const, u: 3 + 4 * (t.b200 + i), height: 4 })),
        { id: 'tor', type: 'tor-switch' as const, u: 45, height: 1 },
        { id: 'mgmt', type: 'mgmt-switch' as const, u: 47, height: 1 },
      ],
      ASSUME.designDeltaTK,
      fluid,
    ),
    racks: ROW_KEYS_ALL.reduce((a, k) => a + d.rows[k].filter((x) => x === t.id).length, 0),
  }))

  const empty: Evaluation = {
    errors,
    templates,
    rows: [],
    totals: {} as Evaluation['totals'],
    plant: { heatKw: 0, dryDesignKw: 0, dryNormalKw: 0, chillerKw: 0, chillerN1Kw: 0, capN1DesignKw: 0, marginKw: 0 },
    cdu,
    checks: [],
    steady: null,
  }
  if (errors.length) return empty

  return withLayout(hallSpecOf(d), () => {
    const steady = computeCooling(cp)
    const w = makeWorld(cp, ep)
    const pw = w.pw
    const speed = cp.pumpSpeedPct / 100

    const rows: RowBudget[] = ROW_KEYS_ALL.map((k) => {
      const ids = d.rows[k]
      const ts = ids.map((id) => templateOf(d, id)!)
      const tb = ids.map((id) => templates.find((x) => x.t.id === id)!.b)
      const rc = steady.byRow[k]
      const itKw = tb.reduce((a, b) => a + b.powerKw, 0)
      const buses = pw.buses.filter((b) => b.row === k)
      return {
        key: k,
        racks: ids.length,
        b200Servers: ts.reduce((a, t) => a + t.b200, 0),
        b300Servers: ts.reduce((a, t) => a + t.b300, 0),
        gpus: tb.reduce((a, b) => a + b.gpuCount, 0),
        itKw,
        liquidKw: rc.loadKw,
        airKw: rc.airKw,
        cduUtilPct: rc.utilPct,
        reqFlowLpm: flowLpmForHeat(rc.loadKw, ASSUME.designDeltaTK, fluid),
        flowLpm: rc.flowLpm,
        deltaT: rc.deltaT,
        setpointHeld: rc.setpointHeld,
        dpBar: rc.dpBar,
        pumpKw: rc.pumps.reduce((a, p) => a + p.powerKw, 0),
        onePumpLpm: operatingPoint(cdu.designLpm, 1, speed).flowLpm,
        busAmpsNormal: Math.max(...buses.map((b) => b.amps)),
        busAmps2N: buses.reduce((a, b) => a + b.amps, 0),
      }
    })

    const groups = w.sim.rows.flatMap((r) => r.groups)
    const servers = (t: 'hgx-b200' | 'hgx-b300') => groups.filter((g) => g.type === t).reduce((a, g) => a + g.servers, 0)
    const b2 = servers('hgx-b200')
    const b3 = servers('hgx-b300')
    const tot = pw.totals
    const upsLoad2N = pw.sides[0].upsOutKw + pw.sides[1].upsOutKw
    const upsCap = upsCapacityKw(ep)
    const lossKw = tot.psuLossKw + tot.busLossKw + tot.upsLossKw + tot.txLossKw
    const heat = steady.totals.liquidKw
    const tRet = steady.totals.fwsReturnC
    const dry = (amb: number) => cp.dryUaKwK * Math.max(0, tRet - amb)
    const chN1 = Math.max(0, cp.chillers - 1) * cp.chillerKw
    const plant = {
      heatKw: heat,
      dryDesignKw: dry(BRIEF.designAmbientC),
      dryNormalKw: dry(BRIEF.normalAmbientC),
      chillerKw: cp.chillers * cp.chillerKw,
      chillerN1Kw: chN1,
      capN1DesignKw: dry(BRIEF.designAmbientC) + chN1,
      marginKw: dry(BRIEF.designAmbientC) + chN1 - heat,
    }
    const batteryMin = upsLoad2N > 0 ? ((ep.batteryKwh * PWR.inverterEff) / upsLoad2N) * 60 : Infinity
    const totals: Evaluation['totals'] = {
      racks: rows.reduce((a, r) => a + r.racks, 0),
      b200Servers: b2,
      b300Servers: b3,
      b200Gpus: b2 * SYSTEMS['hgx-b200'].gpus,
      b300Gpus: b3 * SYSTEMS['hgx-b300'].gpus,
      gpus: (b2 + b3) * 8,
      gpuKw: groups.reduce((a, g) => a + (g.gpus * g.nominalW) / 1000, 0),
      itKw: tot.itKw,
      liquidKw: heat,
      airKw: steady.totals.airKw,
      pumpKw: tot.pumpKw,
      mechKw: tot.mechKw,
      lossKw,
      facilityKw: tot.facilityKw,
      pue: tot.pue ?? tot.facilityKw / tot.itKw,
      upsLoadKw2N: upsLoad2N,
      upsCapKw: upsCap,
      batteryMin,
      fwsFlowLpm: steady.totals.fwsFlowLpm,
      fwsReturnC: tRet,
      gpuMaxC: worldGpuMax(w),
      pfp8DensePf: b2 * 8 * FP8_DENSE_PF['hgx-b200'] + b3 * 8 * FP8_DENSE_PF['hgx-b300'],
    }

    const maxRack = templates.filter((x) => x.racks > 0).reduce((m, x) => (x.b.powerKw > m.b.powerKw ? x : m), templates.find((x) => x.racks > 0)!)
    const maxRackFlow = Math.max(...templates.filter((x) => x.racks > 0).map((x) => x.b.flowLpm))
    const cduMax = rows.reduce((m, r) => (r.cduUtilPct > m.cduUtilPct ? r : m))
    const busMax = rows.reduce((m, r) => (r.busAmps2N > m.busAmps2N ? r : m))
    const onePumpShort = rows.filter((r) => r.onePumpLpm < r.flowLpm * 0.9)
    const notHeld = rows.filter((r) => !r.setpointHeld)
    const approach = cp.tcsSupplySetC - cp.fwsSupplyC
    const txKva = tot.facilityKw / PWR.pf
    const rackCap = DEFAULT_ALARM_CFG.rackCapKw

    const checks: Check[] = [
      { id: 'gpus', group: 'Brief', label: 'Total GPUs', value: f0(totals.gpus), limit: `≥ ${f0(BRIEF.minGpus)}`, status: st(totals.gpus < BRIEF.minGpus), why: 'The client’s compute requirement.' },
      {
        id: 'mix',
        group: 'Brief',
        label: 'Both GPU generations',
        value: `${f0(totals.b200Gpus)} B200 · ${f0(totals.b300Gpus)} B300`,
        limit: `≥ ${BRIEF.minEachType} of each`,
        status: st(totals.b200Gpus < BRIEF.minEachType || totals.b300Gpus < BRIEF.minEachType),
        why: 'Both fleets must be housed. Each server is homogeneous (8 × B200 or 8 × B300); separate B200 and B300 servers may share a rack.',
      },
      {
        id: 'rack-power',
        group: 'Rack',
        label: 'Highest rack power',
        value: `${f1(maxRack.b.powerKw)} kW (${maxRack.t.name})`,
        limit: `≤ ${rackCap} kW rack rating`,
        status: st(maxRack.b.powerKw > rackCap, maxRack.b.powerKw > rackCap * 0.9),
        why: 'Rack PDUs, power whips and the rack’s rated power set this limit (educational rack rating, see Alarms → thresholds).',
      },
      {
        id: 'rack-flow',
        group: 'Rack',
        label: 'Highest rack coolant flow at 10 K',
        value: `${f0(maxRackFlow)} L/min`,
        limit: `≤ ${RACK_MANIFOLD_LPM} L/min manifold`,
        status: st(maxRackFlow > RACK_MANIFOLD_LPM, maxRackFlow > RACK_MANIFOLD_LPM * 0.9),
        why: 'Rack manifold and quick-disconnect rated flow (educational assumption). This is rack-level capacity; the CDU check below is facility-level.',
      },
      {
        id: 'cdu-cap',
        group: 'Cooling',
        label: 'CDU utilisation (worst row)',
        value: `${f0(cduMax.cduUtilPct)} % (row ${cduMax.key}: ${f0(cduMax.liquidKw)} of ${cp.cduCapacityKw} kW)`,
        limit: '≤ 100 % (aim ≤ 90 %)',
        status: st(cduMax.cduUtilPct > 100, cduMax.cduUtilPct > 90),
        why: 'Each row’s liquid heat must fit its CDU’s rated capacity at the rated approach temperature.',
      },
      {
        id: 'setpoint',
        group: 'Cooling',
        label: 'CDUs hold TCS supply setpoint (normal day)',
        value: notHeld.length ? `not held: ${notHeld.map((r) => r.key).join(', ')}` : 'all rows held',
        limit: 'all rows',
        status: st(notHeld.length > 0),
        why: 'With the FWS valve fully open the CDU can no longer hold its setpoint; GPUs then run hotter than designed.',
      },
      {
        id: 'approach',
        group: 'Cooling',
        label: 'CDU approach (TCS set − FWS supply)',
        value: `${f1(approach)} K`,
        limit: `≥ ${ASSUME.ratedApproachK} K rated`,
        status: st(approach < 1, approach < ASSUME.ratedApproachK),
        why: 'The CDU heat exchanger is rated at a 3 K approach. A smaller approach needs a larger exchanger than rated or more facility-water flow.',
      },
      {
        id: 'pump-n1',
        group: 'Cooling',
        label: 'Pump redundancy (N+1): one pump alone',
        value: onePumpShort.length ? `${f0(onePumpShort[0].onePumpLpm)} L/min < 90 % of ${f0(onePumpShort[0].flowLpm)} (row ${onePumpShort[0].key})` : `${f0(rows[0].onePumpLpm)} L/min, ≥ 90 % of running flow`,
        limit: '≥ 90 % of normal flow',
        status: st(false, onePumpShort.length > 0),
        why: 'Each CDU has duty + standby pumps. If both normally run (to share load), losing one cuts flow until speed rises.',
      },
      {
        id: 'gpu-steady',
        group: 'Cooling',
        label: 'Hottest GPU, steady state (normal day)',
        value: `${f1(totals.gpuMaxC)} °C`,
        limit: `< ${BRIEF.gpuLimitC} °C warning`,
        status: st(totals.gpuMaxC >= BRIEF.gpuLimitC, totals.gpuMaxC >= BRIEF.gpuLimitC - 5),
        why: 'T_case = T_coolant + P·R_th. Keep margin below the warning and the 85 °C throttle point (educational thresholds).',
      },
      {
        id: 'plant-n1',
        group: 'Plant',
        label: `Heat rejection, ${BRIEF.designAmbientC} °C day with one chiller out (N−1)`,
        value: `${f0(plant.capN1DesignKw)} kW (dry ${f0(plant.dryDesignKw)} + chillers ${f0(plant.chillerN1Kw)}) for ${f0(plant.heatKw)} kW`,
        limit: '≥ heat load',
        status: st(plant.marginKw < 0, plant.marginKw < plant.heatKw * 0.1),
        why: 'Dry coolers reject UA·(T_FWS,return − T_outdoor); trim chillers cover the rest. Sized for the design hot day with one chiller unavailable.',
      },
      {
        id: 'ups-2n',
        group: 'Electrical',
        label: 'UPS load if one side is lost (2N)',
        value: `${f0(upsLoad2N)} kW of ${f0(upsCap)} kW (${f0((upsLoad2N / upsCap) * 100)} %)`,
        limit: '≤ 100 % (aim ≤ 90 %)',
        status: st(upsLoad2N > upsCap, upsLoad2N > upsCap * 0.9),
        why: 'In 2N each UPS side must carry the whole critical load alone.',
      },
      {
        id: 'busway-2n',
        group: 'Electrical',
        label: 'Busway current if one side is lost (worst row)',
        value: `${f0(busMax.busAmps2N)} A (row ${busMax.key})`,
        limit: `≤ ${ep.buswayRatingA} A`,
        status: st(busMax.busAmps2N > ep.buswayRatingA, busMax.busAmps2N > ep.buswayRatingA * 0.9),
        why: 'I = P/(√3·V·PF). With side A lost, side B’s busway carries the whole row.',
      },
      {
        id: 'tx-gen',
        group: 'Electrical',
        label: 'Transformer / generator if one side carries the site',
        value: `${f0(txKva)} kVA · ${f0(tot.facilityKw)} kW`,
        limit: `≤ ${f0(PWR.txKva)} kVA · ≤ ${f0(PWR.genKw)} kW`,
        status: st(txKva > PWR.txKva || tot.facilityKw > PWR.genKw, txKva > PWR.txKva * 0.9),
        why: 'Fixed by the hall shell. The whole facility load (IT, losses, mechanical) must fit one side.',
      },
      {
        id: 'battery',
        group: 'Electrical',
        label: 'UPS battery ride-through (one side, full load)',
        value: Number.isFinite(batteryMin) ? `${f1(batteryMin)} min` : '—',
        limit: `≥ ${BRIEF.batteryMinMin} min`,
        status: st(batteryMin < 1, batteryMin < BRIEF.batteryMinMin),
        why: 'The battery bridges generator start (≈ 12 s) and failed-start retries. Usable energy × inverter efficiency ÷ load.',
      },
      {
        id: 'pue',
        group: 'Efficiency',
        label: `PUE (normal day, ${BRIEF.normalAmbientC} °C outdoor)`,
        value: totals.pue.toFixed(3),
        limit: `≤ ${BRIEF.pueMax}`,
        status: st(totals.pue > BRIEF.pueMax),
        why: 'Total facility power ÷ IT power. Electrical losses, pumps, dry coolers, chillers and residual air cooling.',
      },
    ]
    return { errors, templates, rows, totals, plant, cdu, checks, steady }
  })
}
