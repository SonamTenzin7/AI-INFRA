import { SYSTEMS } from '../data/hardware'
import { RACK_BY_ID } from '../data/layout'
import { useSim } from '../sim/engine'
import { amps3ph, psuEff, PWR, serverKw, tripTimeS, upsCapacityKw } from '../sim/power'
import type { PowerProbe } from '../sim/probe'
import { useAppStore } from '../store/useAppStore'
import { Big } from './ProbeCard'
import { busState, GEN_LABEL, SRC_LABEL, ST, UPS_LABEL, upsTone } from './PowerPanel'

type Tone = 'warn' | 'crit' | undefined
const f0 = (x: number) => x.toFixed(0)
const f1 = (x: number) => x.toFixed(1)

/** Live electrical values at the clicked point of the power chain. */
export function PowerCard({ probe }: { probe: PowerProbe }) {
  const pw = useSim((s) => s.snap.power)
  const rows = useSim((s) => s.snap.rows)
  const ep = useAppStore((s) => s.elec)
  const load = useAppStore((s) => s.cooling.itLoadPct)
  const setElec = useAppStore((s) => s.setElec)
  const resetBreakers = useSim((s) => s.resetBreakers)
  const side = probe.side ?? 'A'
  const sd = pw.sides[side === 'A' ? 0 : 1]
  const cap = upsCapacityKw(ep)

  let title = ''
  let state = ''
  let tone: keyof typeof ST = 'ok'
  const cells: { label: string; value: string; sub?: string; tone?: Tone }[] = []
  const notes: string[] = []
  let actions: React.ReactNode = null

  switch (probe.equip) {
    case 'utility': {
      title = `Utility incomer ${side} · ${PWR.mvKv} kV`
      state = sd.utilityOk ? 'Energised' : 'LOST'
      tone = sd.utilityOk ? 'ok' : 'crit'
      cells.push({ label: 'Import', value: `${f0(sd.utilKw)} kW` }, { label: 'MV current', value: `${f1(amps3ph(sd.utilKw, PWR.mvKv * 1000))} A`, sub: 'I = P / (√3·V·PF)' })
      if (!sd.utilityOk) notes.push('The grid feed is dead. The UPS battery carries the IT load until the generator is ready and the ATS transfers.')
      break
    }
    case 'tx': {
      const kva = sd.source === 'utility' ? sd.lvKw / PWR.pf : 0
      title = `Transformer TX-${side} · ${PWR.mvKv} kV / ${PWR.lvV} V, ${PWR.txKva.toLocaleString()} kVA`
      state = sd.source === 'utility' ? 'On load' : sd.utilityOk ? 'Energised, no load' : 'De-energised'
      tone = sd.source === 'utility' ? 'ok' : 'off'
      cells.push(
        { label: 'Loading', value: `${f0(kva)} kVA`, sub: `${f0((kva / PWR.txKva) * 100)} % of rating`, tone: kva > PWR.txKva ? 'crit' : undefined },
        { label: 'Losses', value: `${f1(sd.txLossKw)} kW`, sub: 'P0 + Pk·(S/Sr)²' },
        { label: 'LV current', value: `${f0(amps3ph(sd.lvKw))} A` },
      )
      break
    }
    case 'lv': {
      title = `LV switchboard ${side} + ATS`
      state = SRC_LABEL[sd.source]
      tone = sd.source === 'utility' ? 'ok' : sd.source === 'gen' ? 'warn' : 'crit'
      cells.push(
        { label: 'Board load', value: `${f0(sd.lvKw)} kW` },
        { label: 'Current', value: `${f0(amps3ph(sd.lvKw))} A` },
        { label: 'UPS input', value: `${f0(sd.upsInKw)} kW` },
        { label: 'Mechanical', value: `${f0(sd.mechKw)} kW`, sub: 'half the cooling plant' },
      )
      if (sd.detectT !== null) notes.push(`Confirming utility loss: generator start signal in ${f1(Math.max(0, sd.detectT))} s.`)
      if (sd.retransferT !== null) notes.push(`Utility is back. Retransfer after ${f0(Math.max(0, sd.retransferT))} s of stable supply.`)
      break
    }
    case 'gen': {
      title = `Standby generator G-${side} · ${(PWR.genKw / 1000).toFixed(1)} MW`
      state = GEN_LABEL[sd.gen]
      tone = sd.gen === 'failed' ? 'crit' : sd.gen === 'off' ? 'off' : 'warn'
      cells.push(
        { label: 'Output', value: `${f0(sd.genKw)} kW`, sub: `${f0((sd.genKw / PWR.genKw) * 100)} % of rating`, tone: sd.genKw > PWR.genKw ? 'crit' : undefined },
        { label: 'Start time', value: `${PWR.detectS + PWR.genStartS} s`, sub: `detect ${PWR.detectS} s + crank ${PWR.genStartS} s` },
      )
      if (sd.gen === 'starting') notes.push(`Cranking: rated voltage and frequency in ${f1(Math.max(0, sd.genT))} s.`)
      if (sd.source === 'gen' && sd.walkIn < 1) notes.push(`UPS walk-in: ${f0(sd.walkIn * 100)} % of the UPS load is on the generator; the battery supplies the rest.`)
      actions = (
        <button className="btn" onClick={() => setElec({ genAvail: side === 'A' ? [!ep.genAvail[0], ep.genAvail[1]] : [ep.genAvail[0], !ep.genAvail[1]] })}>
          {ep.genAvail[side === 'A' ? 0 : 1] ? 'Make it fail to start' : 'Repair generator'}
        </button>
      )
      break
    }
    case 'ups':
    case 'battery': {
      title = probe.equip === 'ups' ? `UPS-${side} · ${ep.upsModules} × ${PWR.upsModuleKw} kW modules` : `UPS-${side} battery · ${ep.batteryKwh} kWh usable`
      state = UPS_LABEL[sd.ups]
      tone = upsTone(sd)
      cells.push(
        { label: 'Output', value: `${f0(sd.upsOutKw)} kW`, sub: `${f0(sd.upsLoadFrac * 100)} % of ${cap.toLocaleString()} kW`, tone: sd.upsLoadFrac > 1 ? 'crit' : sd.upsLoadFrac > 0.8 ? 'warn' : undefined },
        { label: 'Efficiency', value: sd.upsOutKw > 0 ? `${f1(sd.upsEff * 100)} %` : '—', sub: `loss ${f0(sd.upsLossKw)} kW` },
        { label: 'Battery', value: `${f0(sd.soc * 100)} %`, sub: sd.battKw > 1 ? `discharging ${f0(sd.battKw)} kW` : sd.battKw < -1 ? `charging ${f0(-sd.battKw)} kW` : 'float', tone: sd.soc < 0.2 ? 'crit' : sd.battKw > 1 ? 'warn' : undefined },
        { label: 'Runtime at this load', value: sd.runtimeMin == null ? '—' : `${f1(sd.runtimeMin)} min`, sub: 'E·SOC / (P/η_inv)' },
      )
      const n1 = (ep.upsModules - 1) * PWR.upsModuleKw
      const other = pw.sides[side === 'A' ? 1 : 0]
      const whole = sd.upsOutKw + other.upsOutKw
      notes.push(
        `If the other side fails this UPS must carry ≈ ${f0(whole)} kW: ${f0((whole / cap) * 100)} % of its capacity${whole > n1 ? `, and more than its N+1 capacity (${n1.toLocaleString()} kW)` : ''}.`,
      )
      if (sd.overloadT > 0) notes.push(`Overloaded: transfer to static bypass in ${f0(Math.max(0, PWR.upsOverloadS - sd.overloadT))} s.`)
      actions = (
        <button className="btn" onClick={() => setElec({ upsFault: side === 'A' ? [!ep.upsFault[0], ep.upsFault[1]] : [ep.upsFault[0], !ep.upsFault[1]] })}>
          {ep.upsFault[side === 'A' ? 0 : 1] ? 'Clear UPS fault' : 'Inject UPS fault'}
        </button>
      )
      break
    }
    case 'rpp': {
      title = `Output distribution PDU-${side}`
      state = sd.upsLive ? 'Live' : 'Dead'
      tone = sd.upsLive ? 'ok' : 'crit'
      cells.push({ label: 'Load', value: `${f0(sd.rppKw)} kW` }, { label: 'Current', value: `${f0(amps3ph(sd.rppKw))} A` })
      break
    }
    case 'busway': {
      const b = pw.buses.find((x) => x.key === `${probe.row}:${side}`)
      if (!b) return null
      const m = b.amps / ep.buswayRatingA
      title = `Busway row ${b.row} · side ${side} · ${ep.buswayRatingA} A`
      state = busState(b)
      tone = b.tripped ? 'crit' : !b.live ? 'off' : m > 1 ? 'crit' : m > 0.8 ? 'warn' : 'ok'
      cells.push(
        { label: 'Current', value: `${f0(b.amps)} A`, sub: `${f0(m * 100)} % of rating`, tone: m > 1 ? 'crit' : m > 0.8 ? 'warn' : undefined },
        { label: 'Power', value: `${f0(b.kw)} kW` },
        { label: 'I²R loss', value: `${f1(b.lossKw)} kW`, sub: `R ≈ ${(PWR.buswayMohmPerM * PWR.buswayLenM).toFixed(2)} mΩ/phase` },
        { label: 'Voltage drop', value: `${b.vdropPct.toFixed(2)} %` },
        { label: 'Breaker thermal', value: `${f0(Math.min(1, b.heat) * 100)} %`, sub: Number.isFinite(tripTimeS(m)) ? `trips in ${f0(Math.max(0, (1 - b.heat) * tripTimeS(m)))} s` : 'below pickup', tone: b.heat > 0.5 ? 'crit' : b.heat > 0.02 ? 'warn' : undefined },
      )
      const other = pw.buses.find((x) => x.row === b.row && x.side !== side)!
      const whole = amps3ph(b.kw + other.kw)
      notes.push(`If the other side's busway fails, this one carries ≈ ${f0(whole)} A (${f0((whole / ep.buswayRatingA) * 100)} % of rating).${whole > ep.buswayRatingA ? ' That is an overload: it would trip.' : ''}`)
      const open = ep.buswayOpen.includes(b.key)
      actions = (
        <div className="flex gap-1.5">
          <button className="btn" onClick={() => setElec({ buswayOpen: open ? ep.buswayOpen.filter((k) => k !== b.key) : [...ep.buswayOpen, b.key] })}>
            {open ? 'Close breaker' : 'Open breaker (maintenance)'}
          </button>
          {b.tripped && (
            <button className="btn border-red-400/50 bg-red-500/15 text-red-100" onClick={resetBreakers}>
              Reset trip
            </button>
          )}
        </div>
      )
      break
    }
    case 'rack-pdu': {
      const rp = probe.rackId ? pw.racks[probe.rackId] : undefined
      const rack = probe.rackId ? RACK_BY_ID.get(probe.rackId) : undefined
      if (!rp || !rack) return null
      const i = side === 'A' ? 0 : 1
      title = `Rack ${rack.label} · rack PDU ${side}`
      state = rp.live[i] ? 'Live' : 'Dead'
      tone = rp.live[i] ? 'ok' : 'crit'
      cells.push(
        { label: `Feed ${side} load`, value: `${f1(rp.kw[i])} kW` },
        { label: 'Current / phase', value: `${f0(rp.amps[i])} A` },
        { label: 'Rack total', value: `${f1(rp.kw[0] + rp.kw[1])} kW`, sub: `A ${f1(rp.kw[0])} · B ${f1(rp.kw[1])}` },
      )
      if (rp.live[0] !== rp.live[1]) notes.push('Only one feed is live, so this PDU carries the whole rack.')
      break
    }
    case 'psu': {
      const rack = probe.rackId ? RACK_BY_ID.get(probe.rackId) : undefined
      const item = rack?.items.find((x) => x.id === probe.itemId)
      if (!rack || !item || (item.type !== 'hgx-b200' && item.type !== 'hgx-b300')) return null
      const sys = SYSTEMS[item.type]
      const row = rows.find((r) => r.key === `${rack.pod}${rack.row}`)
      const gi = row?.groups.findIndex((x) => x.items.includes(item.id)) ?? -1
      const g = gi >= 0 ? row!.groups[gi] : undefined
      const sup = pw.supply[`${rack.pod}${rack.row}`]
      const feeds = sup?.feeds ?? 2
      const n = sup && gi >= 0 ? (sup.psuOnline[gi] ?? feeds * sys.psu.perFeed) : feeds * sys.psu.perFeed
      const kw = g ? serverKw(item.type, load, g.powerW, g.unpowered) : 0
      const eff = psuEff(item.type, kw, n)
      title = `Server PSUs · ${sys.psu.value}`
      const failed = g?.psuFailed ?? 0
      state = n === 0 ? 'NO POWER' : failed ? `${failed} PSU${failed > 1 ? 's' : ''} FAILED` : feeds === 2 ? 'A + B, sharing' : 'ONE FEED'
      tone = n === 0 ? 'crit' : n < 2 ? 'crit' : n < sys.psuCount ? 'warn' : 'ok'
      cells.push(
        { label: 'Server input', value: `${f1(kw)} kW` },
        { label: 'PSUs on line', value: `${n} of ${sys.psuCount}`, sub: `${f0(n ? (kw * eff * 100) / (n * sys.psu.ratingW / 1000) : 0)} % load each` },
        { label: 'PSU efficiency', value: n ? `${f1(eff * 100)} %` : '—', sub: `loss ${f0(kw * (1 - eff) * 1000)} W` },
        { label: 'GPU power', value: g ? `${f0(g.powerW)} W` : '—', sub: g?.capped ? 'POWER CAPPED' : `TDP ${sys.gpuTdpW.w} W`, tone: g?.capped ? 'warn' : undefined },
      )
      notes.push(`Source: ${sys.psu.source}.`)
      break
    }
  }

  return (
    <div className="panel p-4 text-xs">
      <div className="flex items-center gap-2">
        <span className="h-3 w-3 rounded-full ring-1 ring-white/20" style={{ background: ST[tone] }} />
        <h3 className="panel-h">Electrical · live model</h3>
      </div>
      <p className="mt-1 text-sm text-slate-100">{title}</p>
      <p className={`text-[11px] ${tone === 'crit' ? 'text-red-300' : tone === 'warn' ? 'text-amber-300' : 'text-slate-400'}`}>{state}</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {cells.map((c) => (
          <Big key={c.label} {...c} />
        ))}
      </div>
      {notes.map((n) => (
        <p key={n} className="mt-2 rounded border border-amber-400/25 bg-amber-400/5 p-1.5 text-[11px] text-amber-100/90">
          {n}
        </p>
      ))}
      {actions && <div className="mt-2">{actions}</div>}
      <p className="mt-2 text-[10px] text-slate-500">Educational model: balanced three-phase, assumed ratings. Not a power-system study.</p>
    </div>
  )
}
