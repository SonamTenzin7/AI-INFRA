import { RACK_BY_ID } from '../data/layout'
import { FLUIDS, lpmToMass } from './coolant'
import { ASSUME, serverCooling, velocity, type CoolingState } from './cooling'

export type Probe =
  | { kind: 'cdu' | 'tcs-sup' | 'tcs-ret' | 'fws' | 'fwr' | 'cdu-int-sup' | 'cdu-int-ret'; row: string }
  | { kind: 'rack-sup' | 'rack-ret'; row: string; rackId: string }
  | { kind: 'srv-sup' | 'srv-ret' | 'gpu-plate'; row: string; rackId: string; itemId: string; gpu?: number }
  | { kind: 'main-fws' | 'main-fwr' }
  | PowerProbe

export type PowerEquip = 'utility' | 'tx' | 'lv' | 'gen' | 'ups' | 'battery' | 'rpp' | 'busway' | 'rack-pdu' | 'psu'
/** A point in the electrical chain (read by PowerCard from the live power state). */
export interface PowerProbe {
  kind: 'pwr'
  equip: PowerEquip
  side?: 'A' | 'B'
  row?: string
  rackId?: string
  itemId?: string
}

export interface Reading {
  title: string
  fluid: string
  tempC: number
  flowLpm: number
  velocity: number
  pipeIdMm: number
  pressureBar: number | null
  heatKw: number | null
  notes: string[]
  extra?: [string, string][]
}

const fmtDn = (m: number) => Math.round(m * 1000)

/** Value of the stream at a probe location, from the steady-state model. */
export function readProbe(s: CoolingState, p: Probe): Reading | null {
  if (p.kind === 'pwr') return null
  const water = FLUIDS.water
  if (p.kind === 'main-fws' || p.kind === 'main-fwr') {
    const t = p.kind === 'main-fws' ? (s.rows[0]?.fws.tIn ?? s.params.fwsSupplyC) : s.totals.fwsReturnC
    const q = s.rows.reduce((a, r) => a + r.loadKw, 0)
    return {
      title: p.kind === 'main-fws' ? 'Facility water supply main' : 'Facility water return main',
      fluid: water.name,
      tempC: t,
      flowLpm: s.totals.fwsFlowLpm,
      velocity: velocity(s.totals.fwsFlowLpm, ASSUME.pipeId.fwsMain),
      pipeIdMm: fmtDn(ASSUME.pipeId.fwsMain),
      pressureBar: null,
      heatKw: q,
      notes: ['Combined flow of all four CDUs. The return temperature is the flow-weighted mix of the CDU outlets.'],
    }
  }

  if (!('row' in p)) return null
  const row = s.byRow[p.row]
  if (!row) return null
  const fl = s.fluid
  const base = { fluid: fl.name, notes: [] as string[] }
  const noFlow = row.status === 'no-flow'
  if (noFlow) base.notes.push('No TCS flow: there is no steady state. Coolant temperatures climb and the GPUs throttle, then shut down. Watch it happen in the Cooling tab chart.')
  if (row.status === 'setpoint-lost') base.notes.push(`The CDU cannot hold its ${s.params.tcsSupplySetC} °C setpoint with the FWS valve fully open, so the supply temperature has drifted up.`)

  switch (p.kind) {
    case 'cdu':
    case 'tcs-sup':
    case 'cdu-int-sup':
      return {
        ...base,
        title: p.kind === 'tcs-sup' ? `TCS supply header · row ${p.row}` : p.kind === 'cdu' ? `CDU ${row.cduId} · supply outlet` : 'CDU internal · HX outlet → supply',
        tempC: row.tSupply,
        flowLpm: row.flowLpm,
        velocity: velocity(row.flowLpm, p.kind === 'tcs-sup' ? ASSUME.pipeId.header : ASSUME.pipeId.cdu),
        pipeIdMm: fmtDn(p.kind === 'tcs-sup' ? ASSUME.pipeId.header : ASSUME.pipeId.cdu),
        pressureBar: p.kind === 'tcs-sup' ? row.pressure.cduOut : row.pressure.cduOut,
        heatKw: row.loadKw,
        extra: [['Capacity available to absorb', `${row.loadKw.toFixed(0)} kW at ΔT ${fmt(row.deltaT)} K`]],
      }
    case 'tcs-ret':
    case 'cdu-int-ret':
      return {
        ...base,
        title: p.kind === 'tcs-ret' ? `TCS return header · row ${p.row}` : 'CDU internal · return → pumps → HX',
        tempC: row.tReturn,
        flowLpm: row.flowLpm,
        velocity: velocity(row.flowLpm, p.kind === 'tcs-ret' ? ASSUME.pipeId.header : ASSUME.pipeId.cdu),
        pipeIdMm: fmtDn(p.kind === 'tcs-ret' ? ASSUME.pipeId.header : ASSUME.pipeId.cdu),
        pressureBar: p.kind === 'tcs-ret' ? row.pressure.rackOut : row.pressure.cduIn,
        heatKw: row.loadKw,
        extra: [['Heat picked up in the racks', `${row.loadKw.toFixed(0)} kW → ΔT ${fmt(row.deltaT)} K`]],
      }
    case 'fws':
    case 'fwr':
      return {
        ...base,
        fluid: water.name,
        title: `${p.kind === 'fws' ? 'Facility water supply' : 'Facility water return'} · ${row.cduId}`,
        tempC: p.kind === 'fws' ? row.fws.tIn : row.fws.tOut,
        flowLpm: row.fws.flowLpm,
        velocity: velocity(row.fws.flowLpm, ASSUME.pipeId.fwsBranch),
        pipeIdMm: fmtDn(ASSUME.pipeId.fwsBranch),
        pressureBar: null,
        heatKw: row.loadKw,
        extra: [['CDU control valve', `${fmt(row.fws.valvePct, 0)} % open`]],
      }
    case 'rack-sup':
    case 'rack-ret': {
      const rc = row.racks.find((r) => r.rackId === p.rackId)
      const rack = RACK_BY_ID.get(p.rackId)
      if (!rc || !rack) return null
      const sup = p.kind === 'rack-sup'
      return {
        ...base,
        title: `Rack ${rack.label} ${sup ? 'supply' : 'return'} manifold`,
        tempC: sup ? rc.tIn : rc.tOut,
        flowLpm: rc.flowLpm,
        velocity: velocity(rc.flowLpm, ASSUME.pipeId.drop),
        pipeIdMm: fmtDn(ASSUME.pipeId.drop),
        pressureBar: sup ? row.pressure.rackIn : row.pressure.rackOut,
        heatKw: rc.liquidKw,
        extra: [
          ['Rack heat to liquid', `${rc.liquidKw.toFixed(1)} kW`],
          ['Rack heat to air', `${rc.airKw.toFixed(1)} kW`],
        ],
      }
    }
    case 'srv-sup':
    case 'srv-ret':
    case 'gpu-plate': {
      const rack = RACK_BY_ID.get(p.rackId)
      const item = rack?.items.find((i) => i.id === p.itemId)
      if (!rack || !item) return null
      const sc = serverCooling(s, rack, item)
      if (!sc) return null
      if (p.kind === 'gpu-plate') {
        const g = sc.gpus[p.gpu ?? 0]
        return {
          ...base,
          title: `GPU ${g.index} cold plate`,
          tempC: g.tCoolantOut,
          flowLpm: g.plateLpm,
          velocity: g.plateVelocity,
          pipeIdMm: fmtDn(ASSUME.pipeId.plate),
          pressureBar: null,
          heatKw: g.powerW / 1000,
          extra: [
            ['Coolant in → out', `${fmt(g.tCoolantIn)} → ${fmt(g.tCoolantOut)} °C`],
            ['GPU power (at IT load)', `${g.powerW.toFixed(0)} W`],
            ['Plate thermal resistance', `${Number.isFinite(g.rthKW) ? g.rthKW.toFixed(4) : '∞'} K/W (assumption)`],
            ['Estimated GPU case temperature', `${fmt(g.caseC)} °C`],
            ...(g.throttle !== undefined
              ? ([['Clock state', g.shutdown ? 'SHUT DOWN (thermal protection)' : g.throttle < 0.98 ? `throttled to ${(g.throttle * 100).toFixed(0)} %` : 'full clocks']] as [string, string][])
              : []),
          ],
          notes: [...base.notes, (s.live ? 'Live transient value: the GPU node heats and cools with its own heat capacity (600 J/K, assumption). ' : '') + 'At steady state, case temperature = mean coolant temperature + P × R_th. R_th scales as flow^-0.8 from 0.02 K/W at 2 L/min. Both values are educational assumptions; use the OEM thermal specification for design.'],
        }
      }
      const sup = p.kind === 'srv-sup'
      const m = lpmToMass(sc.flowLpm, fl.rho)
      return {
        ...base,
        title: `Server U${item.u} ${sup ? 'supply' : 'return'} (QD hose)`,
        tempC: sup ? sc.tIn : sc.tOut,
        flowLpm: sc.flowLpm,
        velocity: velocity(sc.flowLpm, ASSUME.pipeId.hose),
        pipeIdMm: fmtDn(ASSUME.pipeId.hose),
        pressureBar: sup ? sc.pIn : sc.pOut,
        heatKw: sc.liquidKw,
        extra: [
          ['Mass flow', `${m.toFixed(3)} kg/s`],
          ['Q = ṁ·cp·ΔT', `${m.toFixed(3)} × ${fl.cp} × ${fmt(sc.tOut - sc.tIn)} = ${(sc.liquidKw).toFixed(2)} kW`],
        ],
      }
    }
  }
}

export function fmt(v: number, d = 1) {
  return Number.isFinite(v) ? v.toFixed(d) : '—'
}
