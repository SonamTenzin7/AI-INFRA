import { describe, expect, it } from 'vitest'
import { RACKS } from '../data/layout'
import { lpmToMass } from './coolant'
import { DEFAULT_COOLING, computeCooling, effectiveness, ntuFromEffectiveness, operatingPoint, serverCooling } from './cooling'

const run = (p: Partial<typeof DEFAULT_COOLING> = {}) => computeCooling({ ...DEFAULT_COOLING, ...p })

describe('ε-NTU helpers', () => {
  it('round-trips effectiveness and NTU', () => {
    for (const cr of [0.3, 0.8, 1]) expect(effectiveness(ntuFromEffectiveness(0.7, cr), cr)).toBeCloseTo(0.7, 9)
  })
})

describe('pumps', () => {
  it('two pumps give more flow than one, but less than double', () => {
    const one = operatingPoint(1500, 1, 1).flowLpm
    const two = operatingPoint(1500, 2, 1).flowLpm
    expect(two).toBeGreaterThan(one)
    expect(two).toBeLessThan(2 * one)
  })
  it('flow scales linearly with speed (affinity law)', () => {
    expect(operatingPoint(1500, 1, 0.5).flowLpm * 2).toBeCloseTo(operatingPoint(1500, 1, 1).flowLpm, 6)
  })
})

describe('row loop at defaults', () => {
  const s = run()
  const r = s.byRow['1A']
  it('holds the supply setpoint', () => {
    expect(r.status).toBe('ok')
    expect(r.tSupply).toBeCloseTo(30, 6)
  })
  it('satisfies Q = ṁ·cp·ΔT on the TCS side', () => {
    const q = (lpmToMass(r.flowLpm, s.fluid.rho) * s.fluid.cp * r.deltaT) / 1000
    expect(q).toBeCloseTo(r.loadKw, 6)
  })
  it('FWS carries the same heat out (energy balance)', () => {
    const q = (lpmToMass(r.fws.flowLpm, 995) * 4180 * (r.fws.tOut - r.fws.tIn)) / 1000
    expect(q).toBeCloseTo(r.loadKw, 3)
  })
  it('pressure falls monotonically around the loop', () => {
    const p = r.pressure
    const seq = [p.discharge, p.cduOut, p.rackIn, p.serverIn, p.serverOut, p.rackOut, p.cduIn]
    for (let i = 1; i < seq.length; i++) expect(seq[i]).toBeLessThan(seq[i - 1])
    expect(p.discharge - p.suction).toBeCloseTo(r.dpBar, 9)
  })
})

describe('responses', () => {
  it('less pump speed → less flow → larger ΔT', () => {
    const a = run().byRow['1A']
    const b = run({ pumpSpeedPct: 50 }).byRow['1A']
    expect(b.flowLpm).toBeLessThan(a.flowLpm)
    expect(b.deltaT).toBeGreaterThan(a.deltaT)
  })
  it('standby pump takes over when the duty pump fails', () => {
    const a = run().byRow['1A']
    const b = run({ pumpAvail: [false, true] }).byRow['1A']
    expect(b.flowLpm).toBeCloseTo(a.flowLpm, 6)
    expect(b.pumps[1].running).toBe(true)
  })
  it('both pumps failed → no flow', () => {
    expect(run({ pumpAvail: [false, false] }).byRow['1A'].status).toBe('no-flow')
  })
  it('warmer setpoint lets the control valve close', () => {
    expect(run({ tcsSupplySetC: 34 }).byRow['1A'].fws.flowLpm).toBeLessThan(run().byRow['1A'].fws.flowLpm)
  })
  it('facility water too warm → setpoint lost and supply rises', () => {
    const r = run({ fwsSupplyC: 29.5 }).byRow['1A']
    expect(r.setpointHeld).toBe(false)
    expect(r.tSupply).toBeGreaterThan(30)
    expect(r.fws.valvePct).toBeCloseTo(100, 6)
  })
  it('higher IT load raises return temperature at fixed flow', () => {
    expect(run({ itLoadPct: 100 }).byRow['1A'].tReturn).toBeGreaterThan(run({ itLoadPct: 60 }).byRow['1A'].tReturn)
  })
})

describe('server / GPU', () => {
  const s = run()
  const rack = RACKS.find((r) => r.kind === 'mixed')!
  const b300 = rack.items.find((i) => i.type === 'hgx-b300')!
  const sc = serverCooling(s, rack, b300)!
  it('GPU case temperature is above coolant temperature', () => {
    expect(sc.gpus[0].caseC).toBeGreaterThan(sc.tOut)
  })
  it('lower flow raises GPU case temperature', () => {
    const lo = serverCooling(run({ pumpSpeedPct: 50 }), rack, b300)!
    expect(lo.gpus[0].caseC).toBeGreaterThan(sc.gpus[0].caseC)
  })
})
