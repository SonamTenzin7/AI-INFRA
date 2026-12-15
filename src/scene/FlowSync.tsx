import { useFrame } from '@react-three/fiber'
import { useEffect } from 'react'
import { RACKS } from '../data/layout'
import { isServer } from '../sim/rack'
import { ASSUME, velocity } from '../sim/cooling'
import { useCooling } from '../sim/useCooling'
import { useAppStore } from '../store/useAppStore'
import { LED_COLORS, flowClock, setStream, statusLed } from './flow'

function serversPerRow() {
  const out: Record<string, number> = {}
  for (const r of RACKS) {
    const k = `${r.pod}${r.row}`
    out[k] = (out[k] ?? 0) + r.items.filter((i) => isServer(i.type)).length
  }
  return out
}

/** Pushes the steady-state model into every pipe material; advances the flow clock. */
export function FlowSync() {
  const s = useCooling()
  const hallVersion = useAppStore((x) => x.hallVersion)
  useEffect(() => {
    const id = ASSUME.pipeId
    const SERVERS_PER_ROW = serversPerRow()
    for (const r of s.rows) {
      const k = r.key
      const perRack = r.flowLpm / Math.max(1, r.racks.length)
      const perServer = r.flowLpm / Math.max(1, SERVERS_PER_ROW[k])
      setStream(`${k}:hdr-sup`, r.tSupply, velocity(r.flowLpm, id.header))
      setStream(`${k}:hdr-ret`, r.tReturn, velocity(r.flowLpm, id.header))
      setStream(`${k}:drop-sup`, r.tSupply, velocity(perRack, id.drop))
      setStream(`${k}:drop-ret`, r.tReturn, velocity(perRack, id.drop))
      setStream(`${k}:hose-sup`, r.tSupply, velocity(perServer, id.hose))
      setStream(`${k}:hose-ret`, r.tReturn, velocity(perServer, id.hose))
      setStream(`${k}:cdu-sup`, r.tSupply, velocity(r.flowLpm, id.cdu))
      setStream(`${k}:cdu-ret`, r.tReturn, velocity(r.flowLpm, id.cdu))
      setStream(`${k}:fws`, r.fws.tIn, velocity(r.fws.flowLpm, id.fwsBranch))
      setStream(`${k}:fwr`, r.fws.tOut, velocity(r.fws.flowLpm, id.fwsBranch))
    }
    for (const [rk, groups] of Object.entries(s.live?.gpu ?? {}))
      for (const [type, g] of Object.entries(groups)) {
        if (!g) continue
        statusLed(rk, type).color.set(g.shutdown ? LED_COLORS.shutdown : g.throttle < 0.98 ? LED_COLORS.throttle : LED_COLORS.ok)
      }
    setStream('main:fws', s.rows[0]?.fws.tIn ?? s.params.fwsSupplyC, velocity(s.totals.fwsFlowLpm, id.fwsMain))
    setStream('main:fwr', s.totals.fwsReturnC, velocity(s.totals.fwsFlowLpm, id.fwsMain))
  }, [s, hallVersion])
  useFrame((_, dt) => {
    flowClock.value += Math.min(dt, 0.1)
  })
  return null
}
