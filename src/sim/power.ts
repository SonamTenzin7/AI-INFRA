/**
 * Electrical model (EDUCATIONAL — simplified; not a power-system study, not OEM-certified).
 *
 * Topology: 2N. Each side (A, B) is an independent chain:
 *
 *   Utility MV ─ transformer ─ LV board ─┬─ UPS (+ battery) ─ PDU/RPP ─ busway per row ─ rack PDU ─ 2 of 4 server PSUs
 *                       generator ─ ATS ─┘  └─ ½ of mechanical plant (heat rejection, air handling)
 *
 * CDU pump A is fed from side A and pump B from side B, either from the UPS output
 * ("pumps on UPS") or straight from the LV board (generator-backed only).
 *
 * What is calculated (all balanced three-phase, steady phasor values each step):
 *   I = P / (√3 · V_LL · PF)            busway / transformer / MV currents
 *   busway loss = 3 · I² · R            voltage drop ≈ √3 · I · R / V_LL
 *   transformer loss = P0 + Pk · (S/Sr)²
 *   UPS loss from an efficiency-vs-load curve; PSU loss from 80 PLUS Titanium minimums
 *   battery: dSOC/dt = −P_batt / E_usable
 *   breaker: inverse-time thermal accumulator (educational curve, compressed in time)
 *   PUE = facility input / IT input
 * Sequences (detect → start → transfer → walk-in → retransfer) are timed state machines.
 *
 * Every constant in PWR is an assumption for teaching unless stated otherwise.
 */
import { SYSTEMS, NETWORK_ITEMS } from '../data/hardware'
import { RACKS, layoutEpoch, type RackDef } from '../data/layout'
import { ASSUME, cduDesign, pumpCurve, type CoolingParams } from './cooling'
import { isServer } from './rack'
import { PLANT, type RowSupply, type SimEvent, type SimState } from './thermal'

export type Side = 'A' | 'B'
export const SIDES: Side[] = ['A', 'B']
type ServerType = 'hgx-b200' | 'hgx-b300'

export const PWR = {
  mvKv: 11,
  lvV: 415,
  /** PSU input power factor with active PFC */
  pf: 0.98,
  txKva: 5000,
  txNoLoadKw: 7,
  /** copper loss at rated kVA */
  txLoadLossKw: 45,
  genKw: 5000,
  /** utility-loss confirmation delay before the generator start signal */
  detectS: 2,
  /** crank to rated voltage/frequency */
  genStartS: 10,
  /** UPS input ramp after transfer to generator */
  walkInS: 10,
  /** stable-utility delay before retransfer (real sites: minutes) */
  retransferS: 30,
  upsModuleKw: 1000,
  /** time at >100 % before the UPS transfers to static bypass */
  upsOverloadS: 60,
  /** double-conversion efficiency vs. load fraction (typical modern transformerless UPS) */
  upsEffCurve: [
    [0, 0.85],
    [0.1, 0.9],
    [0.25, 0.95],
    [0.5, 0.965],
    [0.75, 0.97],
    [1, 0.965],
    [1.5, 0.96],
  ] as [number, number][],
  ecoEff: 0.99,
  bypassEff: 0.995,
  inverterEff: 0.96,
  /** recharge power per kWh of usable capacity (≈2 h recharge) */
  chargeKwPerKwh: 0.5,
  /** 80 PLUS Titanium minimum efficiency, 230 V internal redundant: 10/20/50/100 % load */
  psuEffCurve: [
    [0, 0.8],
    [0.1, 0.9],
    [0.2, 0.94],
    [0.5, 0.96],
    [1, 0.91],
    [1.3, 0.89],
  ] as [number, number][],
  /** busway resistance per phase, mΩ/m (copper, ~1600 A class) */
  buswayMohmPerM: 0.03,
  /** effective length of a row busway incl. its share of the collector, m */
  buswayLenM: 16,
  /** breaker educational inverse-time curve t = k / ((I/In)² − 1), s */
  tripK: 120,
  tripPickup: 1.05,
  /** heat rejection (dry-cooler fans + facility pumps) per kW of liquid heat */
  rejectKwPerKw: 0.04,
  /** chiller + air handling per kW of residual air heat */
  airKwPerKw: 0.25,
  /** lighting, BMS, security… per kW IT */
  miscKwPerKw: 0.01,
}

export interface ElecParams {
  utility: [boolean, boolean]
  genAvail: [boolean, boolean]
  upsFault: [boolean, boolean]
  /** UPS output lost entirely (inverter and static bypass both unavailable) */
  upsOutputFail: [boolean, boolean]
  upsMode: 'double' | 'eco'
  /** installed 1 MW UPS modules per side */
  upsModules: number
  /** usable battery energy per side, kWh */
  batteryKwh: number
  buswayRatingA: number
  pumpsOnUps: boolean
  /** busways opened for maintenance, `${rowKey}:${side}` */
  buswayOpen: string[]
}

export const DEFAULT_ELEC: ElecParams = {
  utility: [true, true],
  genAvail: [true, true],
  upsFault: [false, false],
  upsOutputFail: [false, false],
  upsMode: 'double',
  upsModules: 5,
  batteryKwh: 500,
  buswayRatingA: 1600,
  pumpsOnUps: true,
  buswayOpen: [],
}

export type Source = 'utility' | 'gen' | 'none'
export type GenState = 'off' | 'starting' | 'running' | 'failed'
export type UpsState = 'online' | 'eco' | 'battery' | 'bypass' | 'off'

export interface SideDyn {
  side: Side
  utilityOk: boolean
  source: Source
  detectT: number | null
  gen: GenState
  genT: number
  retransferT: number | null
  ups: UpsState
  soc: number
  walkIn: number
  overloadT: number
  lowBattLogged: boolean
  // outputs of the last step
  lvLive: boolean
  upsLive: boolean
  upsOutKw: number
  upsInKw: number
  upsLossKw: number
  upsLoadFrac: number
  upsEff: number
  /** >0 discharge, <0 charge (kW at the DC bus) */
  battKw: number
  runtimeMin: number | null
  mechKw: number
  pumpKw: number
  lvKw: number
  txLossKw: number
  utilKw: number
  genKw: number
  rppKw: number
}

export interface BusDyn {
  key: string // `${row}:${side}`
  row: string
  side: Side
  open: boolean
  tripped: boolean
  heat: number
  live: boolean
  kw: number
  amps: number
  lossKw: number
  vdropPct: number
}

export interface RackPower {
  kw: [number, number]
  amps: [number, number]
  live: [boolean, boolean]
}

export interface PowerState {
  sides: [SideDyn, SideDyn]
  buses: BusDyn[]
  racks: Record<string, RackPower>
  supply: Record<string, RowSupply>
  totals: {
    itKw: number
    psuLossKw: number
    busLossKw: number
    upsLossKw: number
    txLossKw: number
    mechKw: number
    pumpKw: number
    facilityKw: number
    battKw: number
    pue: number | null
  }
}

export const ROW_KEYS = ['1A', '1B', '2A', '2B']
let rbr: { epoch: number; map: Record<string, RackDef[]> } | null = null
/** racks per row, rebuilt when the hall layout changes */
function racksByRow(): Record<string, RackDef[]> {
  if (!rbr || rbr.epoch !== layoutEpoch()) rbr = { epoch: layoutEpoch(), map: Object.fromEntries(ROW_KEYS.map((k) => [k, RACKS.filter((r) => `${r.pod}${r.row}` === k)])) }
  return rbr.map
}

/* ───────── helpers ───────── */

export function interp(curve: [number, number][], x: number) {
  if (x <= curve[0][0]) return curve[0][1]
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i]
    const [x0, y0] = curve[i - 1]
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  return curve[curve.length - 1][1]
}

/** Three-phase line current, A. */
export function amps3ph(kw: number, vLL = PWR.lvV, pf = PWR.pf) {
  return (kw * 1000) / (Math.sqrt(3) * vLL * pf)
}

/** Seconds to trip at a given multiple of the rating (Infinity below pickup). */
export function tripTimeS(multiple: number) {
  if (multiple <= PWR.tripPickup) return Infinity
  return PWR.tripK / (multiple * multiple - 1)
}

/** Non-GPU server input at a load (CPUs, memory, NICs, fans, PSU loss…), kW. */
export function nonGpuKw(type: ServerType, loadPct: number) {
  const s = SYSTEMS[type]
  return ((s.maxPowerKw.kw - (s.gpus * s.gpuTdpW.w) / 1000) * loadPct) / 100
}

/** Server input power given the GPUs' actual power, kW. */
export function serverKw(type: ServerType, loadPct: number, gpuW: number, unpowered: boolean) {
  if (unpowered) return 0
  return nonGpuKw(type, loadPct) + (SYSTEMS[type].gpus * gpuW) / 1000
}

/** PSU efficiency for a server drawing `inKw` with `n` PSUs sharing it. */
export function psuEff(type: ServerType, inKw: number, n: number) {
  if (n <= 0 || inKw <= 0) return 0
  const r = SYSTEMS[type].psu.ratingW / 1000
  let eff = 0.95
  for (let i = 0; i < 3; i++) eff = interp(PWR.psuEffCurve, (inKw * eff) / (n * r))
  return eff
}

/** Max input a server can draw through `feeds` live feeds (PSU DC rating / efficiency at full load), kW. */
export function serverCapKw(type: ServerType, feeds: number) {
  const s = SYSTEMS[type]
  const n = feeds * s.psu.perFeed
  return n > 0 ? (n * s.psu.ratingW) / 1000 / interp(PWR.psuEffCurve, 1) : 0
}

/** Per-GPU power limit when the server runs on `feeds` feeds, W (Infinity = no cap). */
export function gpuCapW(type: ServerType, feeds: number, loadPct: number) {
  return gpuCapPsus(type, feeds * SYSTEMS[type].psu.perFeed, loadPct)
}

/** Per-GPU power limit with `n` PSUs on line, W (Infinity = all PSUs on line, no cap). */
export function gpuCapPsus(type: ServerType, n: number, loadPct: number) {
  const s = SYSTEMS[type]
  if (n >= s.psuCount) return Infinity
  const capKw = n > 0 ? (n * s.psu.ratingW) / 1000 / interp(PWR.psuEffCurve, 1) : 0
  return Math.max(0, ((capKw - nonGpuKw(type, loadPct)) * 1000) / s.gpus)
}

/** PSUs on line for a server with `failed` PSUs (PSU1, 2 on feed A first) given live feeds: [on A, on B]. */
export function psusOnline(type: ServerType, failed: number, live: [boolean, boolean]): [number, number] {
  const per = SYSTEMS[type].psu.perFeed
  const fA = Math.min(per, failed)
  const fB = Math.max(0, Math.min(per, failed - per))
  return [live[0] ? per - fA : 0, live[1] ? per - fB : 0]
}

export function upsCapacityKw(ep: ElecParams) {
  return ep.upsModules * PWR.upsModuleKw
}

function rowPumpKw(p: CoolingParams, flowLpm: number, running: number) {
  if (running <= 0 || flowLpm <= 0) return 0
  const { k } = pumpCurve(cduDesign(p).designLpm)
  const dpBar = k * flowLpm * flowLpm
  return ((flowLpm / 60000) * dpBar * 1e5) / ASSUME.pumpEfficiency / 1000
}

/* ───────── state ───────── */

function newSide(side: Side): SideDyn {
  return {
    side,
    utilityOk: true,
    source: 'utility',
    detectT: null,
    gen: 'off',
    genT: 0,
    retransferT: null,
    ups: 'online',
    soc: 1,
    walkIn: 1,
    overloadT: 0,
    lowBattLogged: false,
    lvLive: true,
    upsLive: true,
    upsOutKw: 0,
    upsInKw: 0,
    upsLossKw: 0,
    upsLoadFrac: 0,
    upsEff: 0,
    battKw: 0,
    runtimeMin: null,
    mechKw: 0,
    pumpKw: 0,
    lvKw: 0,
    txLossKw: 0,
    utilKw: 0,
    genKw: 0,
    rppKw: 0,
  }
}

export function initPower(): PowerState {
  const buses: BusDyn[] = ROW_KEYS.flatMap((row) =>
    SIDES.map((side) => ({ key: `${row}:${side}`, row, side, open: false, tripped: false, heat: 0, live: true, kw: 0, amps: 0, lossKw: 0, vdropPct: 0 })),
  )
  const supply: Record<string, RowSupply> = {}
  for (const k of ROW_KEYS) supply[k] = { pumps: [true, true], feeds: 2, capW: [], unpowered: [], psuOnline: [] }
  return {
    sides: [newSide('A'), newSide('B')],
    buses,
    racks: {},
    supply,
    totals: { itKw: 0, psuLossKw: 0, busLossKw: 0, upsLossKw: 0, txLossKw: 0, mechKw: 0, pumpKw: 0, facilityKw: 0, battKw: 0, pue: null },
  }
}

function log(events: SimEvent[], t: number, level: SimEvent['level'], msg: string) {
  events.push({ t, level, msg })
  if (events.length > 200) events.splice(0, events.length - 200)
}

/* ───────── step ───────── */

/**
 * Advance the electrical model by `dt` s. Reads the thermal state (GPU powers, pump flows)
 * from `sim`, and writes `pw.supply`, which the thermal model reads on its next step.
 */
export function stepPower(pw: PowerState, sim: SimState, cp: CoolingParams, ep: ElecParams, dt: number) {
  const t = sim.t
  const ev = sim.events
  const L = (level: SimEvent['level'], msg: string) => log(ev, t, level, msg)
  const capKw = upsCapacityKw(ep)

  /* 1 ── sources: utility, generator, ATS ── */
  pw.sides.forEach((sd, i) => {
    const S = sd.side
    const utilOk = ep.utility[i]
    const genOk = ep.genAvail[i]
    if (utilOk !== sd.utilityOk) {
      sd.utilityOk = utilOk
      L(utilOk ? 'info' : 'critical', `Utility ${S} ${utilOk ? 'restored' : 'lost'}`)
    }
    // generator sequence
    if (sd.gen === 'starting') {
      sd.genT -= dt
      if (!genOk) {
        sd.gen = 'failed'
        L('critical', `Generator ${S} failed during start`)
      } else if (sd.genT <= 0) {
        sd.gen = 'running'
        L('info', `Generator ${S} at rated voltage and frequency`)
      }
    } else if (sd.gen === 'running' && !genOk) {
      sd.gen = 'failed'
      L('critical', `Generator ${S} tripped`)
    } else if (sd.gen === 'failed' && genOk && !utilOk) {
      sd.gen = 'starting'
      sd.genT = PWR.genStartS
      L('info', `Generator ${S} restart attempted`)
    }

    switch (sd.source) {
      case 'utility':
        if (!utilOk) {
          sd.source = 'none'
          sd.detectT = PWR.detectS
        }
        break
      case 'none':
        if (utilOk && sd.gen !== 'running') {
          sd.source = 'utility'
          sd.detectT = null
          if (sd.gen === 'starting') sd.gen = 'off'
          L('info', `LV board ${S} back on utility`)
        } else if (sd.gen === 'running') {
          sd.source = 'gen'
          L('info', `ATS ${S} transferred to generator`)
        } else if (sd.detectT !== null) {
          sd.detectT -= dt
          if (sd.detectT <= 0) {
            sd.detectT = null
            if (genOk) {
              sd.gen = 'starting'
              sd.genT = PWR.genStartS
              L('info', `Generator ${S} start signal`)
            } else {
              sd.gen = 'failed'
              L('critical', `Generator ${S} failed to start`)
            }
          }
        }
        break
      case 'gen':
        if (sd.gen !== 'running') {
          sd.source = utilOk ? 'utility' : 'none'
          if (!utilOk) sd.detectT = null
        } else if (utilOk) {
          sd.retransferT ??= PWR.retransferS
          sd.retransferT -= dt
          if (sd.retransferT <= 0) {
            sd.retransferT = null
            sd.source = 'utility'
            sd.gen = 'off'
            L('info', `ATS ${S} retransferred to utility; generator ${S} cooling down`)
          }
        } else sd.retransferT = null
        break
    }
    sd.lvLive = sd.source !== 'none'

    /* 2 ── UPS state ── */
    const prev = sd.ups
    let next: UpsState
    const overloaded = sd.overloadT >= PWR.upsOverloadS
    if (ep.upsOutputFail[i]) next = 'off'
    else if (ep.upsFault[i] || overloaded) next = sd.lvLive ? 'bypass' : 'off'
    else if (sd.lvLive) next = ep.upsMode === 'eco' ? 'eco' : 'online'
    else if (sd.soc > 0) next = 'battery'
    else next = 'off'
    if ((prev === 'battery' || prev === 'off') && (next === 'online' || next === 'eco')) sd.walkIn = 0
    if (next !== prev) {
      sd.ups = next
      if (next === 'battery') L('warning', `UPS ${S} on battery`)
      else if (next === 'off') L('critical', `UPS ${S} output lost${ep.upsOutputFail[i] ? ': UPS failure (inverter and bypass unavailable)' : sd.soc <= 0 ? ': battery exhausted' : ''}. Side ${S} is dead`)
      else if (next === 'bypass')
        L('warning', `UPS ${S} on static bypass (${ep.upsFault[i] ? 'UPS fault' : 'overload'}). Load is unprotected`)
      else if (prev === 'battery' || prev === 'off') L('info', `UPS ${S} back on mains, walking in over ${PWR.walkInS} s`)
      else if (prev === 'bypass') L('info', `UPS ${S} back to ${next === 'eco' ? 'eco-mode' : 'double conversion'}`)
    }
    sd.upsLive = sd.ups !== 'off'
  })

  /* 3 ── busways ── */
  const busByKey: Record<string, BusDyn> = {}
  for (const b of pw.buses) {
    busByKey[b.key] = b
    const wasOpen = b.open
    b.open = ep.buswayOpen.includes(b.key)
    if (b.open !== wasOpen) L('info', `Busway ${b.row} side ${b.side} breaker ${b.open ? 'opened for maintenance' : 'closed'}`)
    b.live = pw.sides[b.side === 'A' ? 0 : 1].upsLive && !b.open && !b.tripped
    b.kw = 0
  }

  /* 4 ── rack and server loads ── */
  const load = cp.itLoadPct
  let itKw = 0
  let psuLossKw = 0
  const racks: Record<string, RackPower> = {}
  const down = new Set(sim.netDown)
  for (const r of sim.rows) {
    const bA = busByKey[`${r.key}:A`]
    const bB = busByKey[`${r.key}:B`]
    const live: [boolean, boolean] = [bA.live, bB.live]
    const feeds = (live[0] ? 1 : 0) + (live[1] ? 1 : 0)
    const capW: number[] = []
    const unpowered: boolean[] = []
    const psuOnline: number[] = []
    const rackKw: Record<string, [number, number]> = {}
    for (const g of r.groups) {
      const [nA, nB] = psusOnline(g.type, g.psuFailed, live)
      const n = nA + nB
      const kw = serverKw(g.type, load, g.powerW, g.unpowered || n === 0)
      const eff = psuEff(g.type, kw, n)
      psuLossKw += g.servers * kw * (1 - eff)
      const e = (rackKw[g.rackId] ??= [0, 0])
      if (n > 0) {
        e[0] += (g.servers * kw * nA) / n
        e[1] += (g.servers * kw * nB) / n
      }
      capW.push(gpuCapPsus(g.type, n, load))
      unpowered.push(n === 0)
      psuOnline.push(n)
    }
    for (const rack of racksByRow()[r.key]) {
      const share: [number, number] = [...(rackKw[rack.id] ?? [0, 0])]
      // network equipment: dual-corded, shares the live feeds; a failed switch draws nothing
      for (const it of rack.items) {
        if (isServer(it.type) || feeds === 0 || down.has(it.id)) continue
        const kw = NETWORK_ITEMS[it.type].powerKw.kw
        if (feeds === 2) {
          share[0] += kw / 2
          share[1] += kw / 2
        } else share[live[0] ? 0 : 1] += kw
      }
      itKw += share[0] + share[1]
      bA.kw += share[0]
      bB.kw += share[1]
      racks[rack.id] = { kw: share, amps: [amps3ph(share[0]), amps3ph(share[1])], live }
    }
    // next thermal step: feeds, GPU caps, pump power availability
    pw.supply[r.key] = {
      feeds,
      capW,
      unpowered,
      psuOnline,
      pumps: [ep.pumpsOnUps ? pw.sides[0].upsLive : pw.sides[0].lvLive, ep.pumpsOnUps ? pw.sides[1].upsLive : pw.sides[1].lvLive],
    }
  }
  pw.racks = racks

  /* 5 ── busway current, loss, breaker thermal model ── */
  const rOhm = (PWR.buswayMohmPerM * PWR.buswayLenM) / 1000
  let busLossKw = 0
  for (const b of pw.buses) {
    b.amps = amps3ph(b.kw)
    b.lossKw = (3 * b.amps * b.amps * rOhm) / 1000
    b.vdropPct = ((Math.sqrt(3) * b.amps * rOhm * PWR.pf) / PWR.lvV) * 100
    busLossKw += b.lossKw
    const m = b.amps / ep.buswayRatingA
    const tt = tripTimeS(m)
    if (Number.isFinite(tt)) b.heat += dt / tt
    else b.heat = Math.max(0, b.heat - dt / PWR.tripK)
    if (!b.tripped && b.heat >= 1) {
      b.tripped = true
      L('critical', `Busway ${b.row} side ${b.side} breaker TRIPPED on overload (${b.amps.toFixed(0)} A = ${(m * 100).toFixed(0)} % of ${ep.buswayRatingA} A)`)
    }
  }

  /* 6 ── pumps, mechanical plant ── */
  const pumpSide = [0, 0]
  for (const r of sim.rows) {
    const running = r.pumps.filter((p) => p.running).length
    const kw = rowPumpKw(cp, r.flowLpm, running)
    r.pumps.forEach((p, i) => {
      if (p.running) pumpSide[i] += kw / running
    })
  }
  const liquidKw = sim.rows.reduce((a, r) => a + r.qLiquidKw, 0)
  const airKw = Math.max(0, itKw - liquidKw)
  // heat-rejection plant: each LV side feeds half of it; chillers add compressor power
  const lvUp = (pw.sides[0].lvLive ? 1 : 0) + (pw.sides[1].lvLive ? 1 : 0)
  sim.plant.powerFrac = lvUp / 2
  const chillerKw = sim.plant.qChKw / PLANT.chillerCop
  const baseMech = PWR.rejectKwPerKw * liquidKw + PWR.airKwPerKw * airKw + PWR.miscKwPerKw * itKw
  const mechTotal = (baseMech * lvUp) / 2 + chillerKw

  /* 7 ── UPS, battery, LV board, transformer, generator ── */
  let upsLossKw = 0
  let txLossKw = 0
  let facilityKw = 0
  let battKwTot = 0
  pw.sides.forEach((sd, i) => {
    const S = sd.side
    const busKw = pw.buses.filter((b) => b.side === S).reduce((a, b) => a + b.kw + b.lossKw, 0)
    sd.rppKw = busKw
    sd.pumpKw = pumpSide[i]
    const out = sd.upsLive ? busKw + (ep.pumpsOnUps ? sd.pumpKw : 0) : 0
    sd.upsOutKw = out
    sd.upsLoadFrac = capKw > 0 ? out / capKw : 0
    // overload timer (latched until the load falls below 95 %)
    if (sd.upsLoadFrac > 1) sd.overloadT += dt
    else if (sd.upsLoadFrac < 0.95) sd.overloadT = 0
    if (sd.upsLoadFrac > 1 && sd.overloadT - dt < PWR.upsOverloadS * 0.5 && sd.overloadT >= PWR.upsOverloadS * 0.5)
      L('warning', `UPS ${S} overloaded at ${(sd.upsLoadFrac * 100).toFixed(0)} %`)

    let eff = 1
    let fromMains = 0
    let batt = 0
    if (sd.ups === 'online' || sd.ups === 'eco') {
      eff = sd.ups === 'eco' ? PWR.ecoEff : interp(PWR.upsEffCurve, sd.upsLoadFrac)
      if (sd.walkIn < 1) sd.walkIn = Math.min(1, sd.walkIn + dt / PWR.walkInS)
      fromMains = (out * sd.walkIn) / eff
      batt = (out * (1 - sd.walkIn)) / PWR.inverterEff
    } else if (sd.ups === 'bypass') {
      eff = PWR.bypassEff
      fromMains = out / eff
    } else if (sd.ups === 'battery') {
      eff = PWR.inverterEff
      batt = out / eff
    }
    // recharge when on mains and fully walked in
    if (sd.lvLive && sd.ups !== 'off' && sd.ups !== 'battery' && sd.walkIn >= 1 && sd.soc < 1) {
      const maxKw = PWR.chargeKwPerKwh * ep.batteryKwh
      const need = ((1 - sd.soc) * ep.batteryKwh * 3600) / dt
      const ch = Math.min(maxKw, need)
      batt = -ch
      fromMains += ch / PWR.inverterEff
    }
    sd.battKw = batt
    sd.soc = Math.min(1, Math.max(0, sd.soc - (batt * dt) / 3600 / Math.max(1, ep.batteryKwh)))
    if (batt > 0 && sd.soc < 0.2 && !sd.lowBattLogged) {
      sd.lowBattLogged = true
      L('warning', `UPS ${S} battery below 20 %`)
    }
    if (sd.soc > 0.5) sd.lowBattLogged = false
    sd.runtimeMin = out > 0 ? ((sd.soc * ep.batteryKwh) / (out / PWR.inverterEff)) * 60 : null
    sd.upsEff = out > 0 ? out / Math.max(1e-9, fromMains + Math.max(0, batt)) : 0
    sd.upsInKw = fromMains
    sd.upsLossKw = Math.max(0, fromMains + batt - out)
    upsLossKw += sd.upsLossKw
    battKwTot += batt

    sd.mechKw = sd.lvLive ? baseMech / 2 + chillerKw / Math.max(1, lvUp) : 0
    const lv = sd.lvLive ? fromMains + sd.mechKw + (ep.pumpsOnUps ? 0 : sd.pumpKw) : 0
    sd.lvKw = lv
    if (sd.source === 'utility') {
      const s = lv / PWR.pf / PWR.txKva
      sd.txLossKw = PWR.txNoLoadKw + PWR.txLoadLossKw * s * s
      sd.utilKw = lv + sd.txLossKw
      sd.genKw = 0
    } else {
      sd.txLossKw = sd.utilityOk ? PWR.txNoLoadKw : 0
      sd.utilKw = sd.txLossKw
      sd.genKw = sd.source === 'gen' ? lv : 0
    }
    txLossKw += sd.txLossKw
    facilityKw += sd.utilKw + sd.genKw
  })

  const pumpKw = pumpSide[0] + pumpSide[1]
  pw.totals = {
    itKw,
    psuLossKw,
    busLossKw,
    upsLossKw,
    txLossKw,
    mechKw: mechTotal,
    pumpKw,
    facilityKw,
    battKw: battKwTot,
    pue: itKw > 1 && battKwTot <= 0.5 ? (facilityKw + Math.min(0, battKwTot)) / itKw : null,
  }
}

/** Operator actions */
export function resetBreakers(pw: PowerState, sim: SimState) {
  for (const b of pw.buses)
    if (b.tripped) {
      b.tripped = false
      b.heat = 0
      log(sim.events, sim.t, 'info', `Busway ${b.row} side ${b.side} breaker reset by operator`)
    }
}
