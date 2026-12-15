import { NETWORK_ITEMS, SYSTEMS } from '../data/hardware'
import type { RackItem } from '../data/layout'
import { flowLpmForHeat, type Fluid } from './coolant'

/** Rack-level liquid limit: manifold + quick-disconnect rated flow (EDUCATIONAL ASSUMPTION). */
export const RACK_MANIFOLD_LPM = 180

export interface RackBudget {
  powerKw: number
  gpuCount: number
  b200Servers: number
  b300Servers: number
  /** All electrical input becomes heat. */
  heatKw: number
  liquidHeatKw: number
  airHeatKw: number
  flowLpm: number
  usedU: number
  totalU: number
}

export function isServer(t: RackItem['type']): t is 'hgx-b200' | 'hgx-b300' {
  return t === 'hgx-b200' || t === 'hgx-b300'
}

export function rackBudget(items: RackItem[], deltaT: number, fluid: Fluid, totalU = 48): RackBudget {
  let powerKw = 0
  let liquidHeatKw = 0
  let gpuCount = 0
  let b200Servers = 0
  let b300Servers = 0
  let usedU = 0
  for (const it of items) {
    usedU += it.height
    if (isServer(it.type)) {
      const s = SYSTEMS[it.type]
      powerKw += s.maxPowerKw.kw
      liquidHeatKw += s.maxPowerKw.kw * s.liquidFraction.f
      gpuCount += s.gpus
      if (it.type === 'hgx-b200') b200Servers++
      else b300Servers++
    } else {
      powerKw += NETWORK_ITEMS[it.type].powerKw.kw // air-cooled
    }
  }
  return {
    powerKw,
    gpuCount,
    b200Servers,
    b300Servers,
    heatKw: powerKw,
    liquidHeatKw,
    airHeatKw: powerKw - liquidHeatKw,
    flowLpm: flowLpmForHeat(liquidHeatKw, deltaT, fluid),
    usedU,
    totalU,
  }
}
