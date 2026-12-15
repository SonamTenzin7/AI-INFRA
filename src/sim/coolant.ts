/**
 * Coolant heat-transport relations — Q = ṁ · cp · ΔT
 *
 *  Q   heat transported                [W]
 *  ṁ   mass flow rate                  [kg/s]
 *  cp  specific heat capacity          [J/(kg·K)]
 *  ΔT  temperature rise (T_out − T_in) [K]  (1 K = 1 °C difference)
 *  V̇   volumetric flow = ṁ / ρ         [m³/s] → ×60 000 for L/min
 *
 * EDUCATIONAL MODEL: constant fluid properties at a representative temperature.
 * Real designs use the coolant vendor's temperature-dependent property tables and
 * OEM-specified flow per cold plate.
 */

export interface Fluid {
  id: 'water' | 'pg25'
  name: string
  /** density, kg/m³ */
  rho: number
  /** specific heat, J/(kg·K) */
  cp: number
  note: string
}

export const FLUIDS: Record<Fluid['id'], Fluid> = {
  water: { id: 'water', name: 'Treated water', rho: 995, cp: 4180, note: '≈30 °C reference values' },
  pg25: {
    id: 'pg25',
    name: 'PG25 (25 % propylene glycol)',
    rho: 1020,
    cp: 3930,
    note: 'Typical ~30–40 °C values — use the fluid vendor datasheet for design',
  },
}

const LPM_PER_M3S = 60_000

/** ṁ = Q / (cp·ΔT) */
export function massFlowKgS(heatW: number, cp: number, deltaT: number): number {
  if (deltaT <= 0) return Infinity
  return heatW / (cp * deltaT)
}

export function massToLpm(massKgS: number, rho: number): number {
  return (massKgS / rho) * LPM_PER_M3S
}

export function lpmToMass(lpm: number, rho: number): number {
  return (lpm / LPM_PER_M3S) * rho
}

/** Volumetric flow needed to carry `heatKw` with a temperature rise of `deltaT`. */
export function flowLpmForHeat(heatKw: number, deltaT: number, fluid: Fluid): number {
  return massToLpm(massFlowKgS(heatKw * 1000, fluid.cp, deltaT), fluid.rho)
}

/** Temperature rise produced when `heatKw` is carried by `lpm` of coolant. */
export function deltaTForFlow(heatKw: number, lpm: number, fluid: Fluid): number {
  const m = lpmToMass(lpm, fluid.rho)
  if (m <= 0) return Infinity
  return (heatKw * 1000) / (m * fluid.cp)
}

/** Heat that `lpm` of coolant carries with a rise of `deltaT` (kW). */
export function heatKwForFlow(lpm: number, deltaT: number, fluid: Fluid): number {
  return (lpmToMass(lpm, fluid.rho) * fluid.cp * deltaT) / 1000
}
