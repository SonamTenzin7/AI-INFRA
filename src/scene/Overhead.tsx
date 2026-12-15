import { CDU_X, NET_X, PODS, RACKS, RACK_H, rackLocalToWorld } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { flowMat } from './flow'
import { busMat } from './PowerSync'
import { M } from './materials'
import { Pickable } from './Pickable'
import { Box, Pipe } from './prims'

type V3 = [number, number, number]
const HEADER_Y = 2.5
const RET_Y = HEADER_Y + 0.12
const R_HEADER = 0.05
const R_DROP = 0.022
const FWS_Y = 3.3
const FWR_Y = 3.45
/** side A busway sits nearer the rack top; side B is offset and higher so the collectors do not clash */
const BUS = [
  { side: 'A' as const, dz: 0.15, y: 2.95, xEnd: 8.1 },
  { side: 'B' as const, dz: 0.34, y: 3.1, xEnd: 8.7 },
]

const rows = PODS.flatMap((p) =>
  (['A', 'B'] as const).map((row) => {
    const f = row === 'A' ? 1 : -1 // front direction (z sign)
    const z = row === 'A' ? p.z - 1.2 : p.z + 1.2
    return { key: `${p.id}${row}`, pod: p.id, row, f, z, zSup: z - f * 0.42, zRet: z - f * 0.64 }
  }),
)

/*
 * Every Pipe is drawn a → b in the direction the coolant flows,
 * so the flow-shader chevrons point downstream.
 */
export function Overhead() {
  const inspect = useAppStore((s) => s.inspect)
  useAppStore((s) => s.hallVersion) // rack drops follow the built layout
  const x0 = CDU_X
  const x1 = NET_X - 0.3

  return (
    <group>
      {rows.map((r) => {
        const racks = RACKS.filter((k) => k.pod === r.pod && k.row === r.row)
        const ctx = `Pod ${r.pod} · row ${r.row}`
        const sup = flowMat(`${r.key}:hdr-sup`)
        const ret = flowMat(`${r.key}:hdr-ret`)
        const dropSup = flowMat(`${r.key}:drop-sup`)
        const dropRet = flowMat(`${r.key}:drop-ret`)
        return (
          <group key={r.key}>
            {/* TCS supply: CDU → header → each rack */}
            <Pickable label={`TCS supply header · ${ctx}`} onPick={() => inspect('tcs-supply', ctx, { kind: 'tcs-sup', row: r.key })}>
              <Pipe a={[x0, RACK_H, r.zSup]} b={[x0, HEADER_Y, r.zSup]} radius={R_HEADER} m={sup} />
              <Pipe a={[x0, HEADER_Y, r.zSup]} b={[x1, HEADER_Y, r.zSup]} radius={R_HEADER} m={sup} />
            </Pickable>
            {/* TCS return: racks → header → CDU */}
            <Pickable label={`TCS return header · ${ctx}`} onPick={() => inspect('tcs-return', ctx, { kind: 'tcs-ret', row: r.key })}>
              <Pipe a={[x1, RET_Y, r.zRet]} b={[x0, RET_Y, r.zRet]} radius={R_HEADER} m={ret} />
              <Pipe a={[x0, RET_Y, r.zRet]} b={[x0, RACK_H, r.zRet]} radius={R_HEADER} m={ret} />
            </Pickable>
            {/* rack drops */}
            {racks.map((k) => {
              const ts = rackLocalToWorld(k, [-0.17, RACK_H - 0.05, -0.53]).toArray() as V3
              const tr = rackLocalToWorld(k, [0.17, RACK_H - 0.05, -0.53]).toArray() as V3
              const upS: V3 = [ts[0], HEADER_Y, ts[2]]
              const upR: V3 = [tr[0], RET_Y, tr[2]]
              return (
                <group key={k.id}>
                  <Pickable
                    label={`Rack ${k.label} supply drop`}
                    onPick={() => inspect('rack-manifold', `Rack ${k.label}`, { kind: 'rack-sup', row: r.key, rackId: k.id })}
                  >
                    <Pipe a={[ts[0], HEADER_Y, r.zSup]} b={upS} radius={R_DROP} m={dropSup} />
                    <Pipe a={upS} b={ts} radius={R_DROP} m={dropSup} />
                  </Pickable>
                  <Pickable
                    label={`Rack ${k.label} return drop`}
                    onPick={() => inspect('rack-manifold', `Rack ${k.label}`, { kind: 'rack-ret', row: r.key, rackId: k.id })}
                  >
                    <Pipe a={tr} b={upR} radius={R_DROP} m={dropRet} />
                    <Pipe a={upR} b={[tr[0], RET_Y, r.zRet]} radius={R_DROP} m={dropRet} />
                  </Pickable>
                </group>
              )
            })}
            {/* facility water branch: mech room ↔ CDU */}
            <Pickable label={`Facility water supply → ${ctx} CDU`} onPick={() => inspect('fws-loop', ctx, { kind: 'fws', row: r.key })}>
              <Pipe a={[8.2, FWS_Y, r.z]} b={[x0 - 0.12, FWS_Y, r.z]} radius={0.05} m={flowMat(`${r.key}:fws`)} />
              <Pipe a={[x0 - 0.12, FWS_Y, r.z]} b={[x0 - 0.12, RACK_H, r.z]} radius={0.05} m={flowMat(`${r.key}:fws`)} />
            </Pickable>
            <Pickable label={`Facility water return ← ${ctx} CDU`} onPick={() => inspect('fws-loop', ctx, { kind: 'fwr', row: r.key })}>
              <Pipe a={[x0 + 0.12, RACK_H, r.z]} b={[x0 + 0.12, FWR_Y, r.z]} radius={0.05} m={flowMat(`${r.key}:fwr`)} />
              <Pipe a={[x0 + 0.12, FWR_Y, r.z]} b={[8.45, FWR_Y, r.z]} radius={0.05} m={flowMat(`${r.key}:fwr`)} />
            </Pickable>
            {/* A and B busways (2N), each with one tap-off per rack feeding that rack's PDU */}
            {BUS.map(({ side, dz, y, xEnd }) => {
              const zb = r.z - r.f * dz
              const m = busMat(`${r.key}:${side}`)
              return (
                <Pickable
                  key={side}
                  label={`Busway ${side} · ${ctx}`}
                  onPick={() => inspect('busway', `${ctx} · side ${side}`, { kind: 'pwr', equip: 'busway', side, row: r.key })}
                >
                  <Box p={[(x0 + xEnd) / 2, y, zb]} s={[xEnd - x0, 0.1, 0.14]} m={m} />
                  {racks.map((k) => {
                    const [px, , pz] = rackLocalToWorld(k, [side === 'A' ? -0.262 : 0.262, 0, -0.5]).toArray()
                    const top = RACK_H + 0.05
                    return (
                      <group key={k.id}>
                        <Box p={[px, y - 0.16, zb]} s={[0.14, 0.2, 0.1]} m={M.busway} />
                        <Box p={[px, (top + y - 0.26) / 2, zb]} s={[0.02, y - 0.26 - top, 0.02]} m={M.port} deco />
                        <Box p={[px, top, (zb + pz) / 2]} s={[0.02, 0.02, Math.abs(zb - pz)]} m={M.port} deco />
                      </group>
                    )
                  })}
                </Pickable>
              )
            })}
            {/* fibre tray */}
            <Pickable label="Fibre tray (compute fabric)" onPick={() => inspect('fiber-tray')}>
              <Box p={[(x0 + NET_X) / 2, 2.6, r.z + r.f * 0.3]} s={[NET_X - x0 + 0.6, 0.015, 0.3]} m={M.tray} />
              <Box p={[(x0 + NET_X) / 2, 2.64, r.z + r.f * 0.3 + 0.15]} s={[NET_X - x0 + 0.6, 0.08, 0.01]} m={M.tray} />
              <Box p={[(x0 + NET_X) / 2, 2.64, r.z + r.f * 0.3 - 0.15]} s={[NET_X - x0 + 0.6, 0.08, 0.01]} m={M.tray} />
            </Pickable>
          </group>
        )
      })}

      {/* facility water mains: dry coolers → pumps → hall (supply); hall → dry coolers (return) */}
      <Pickable label="Facility water supply main" onPick={() => inspect('fws-loop', 'Supply main', { kind: 'main-fws' })}>
        {(
          [
            [[16.7, 2.2, 2.2], [16.7, FWS_Y, 2.2]],
            [[16.7, FWS_Y, 2.2], [16.7, FWS_Y, 0.3]],
            [[16.7, FWS_Y, 0.3], [8.2, FWS_Y, 0.3]],
            [[8.2, FWS_Y, 0.3], [8.2, FWS_Y, -4.2]],
            [[8.2, FWS_Y, 0.3], [8.2, FWS_Y, 4.2]],
            [[8.05, 1.3, 2.5], [8.05, FWS_Y, 2.5]],
          ] as [V3, V3][]
        ).map(([a, b], i) => (
          <Pipe key={i} a={a} b={b} radius={0.08} m={flowMat('main:fws')} />
        ))}
      </Pickable>
      <Pickable label="Facility water return main" onPick={() => inspect('fws-loop', 'Return main', { kind: 'main-fwr' })}>
        {(
          [
            [[8.45, FWR_Y, -4.2], [8.45, FWR_Y, -0.3]],
            [[8.45, FWR_Y, 4.2], [8.45, FWR_Y, -0.3]],
            [[8.45, FWR_Y, -0.3], [16.9, FWR_Y, -0.3]],
            [[16.9, FWR_Y, -0.3], [16.9, FWR_Y, 2.2]],
            [[16.9, FWR_Y, 2.2], [16.9, 2.2, 2.2]],
          ] as [V3, V3][]
        ).map(([a, b], i) => (
          <Pipe key={i} a={a} b={b} radius={0.08} m={flowMat('main:fwr')} />
        ))}
      </Pickable>
      {/* busway collectors from the A / B output PDUs */}
      {BUS.map(({ side, y, xEnd }) => (
        <Pickable key={side} label={`Busway feeder ${side} from PDU-${side}`} onPick={() => inspect('rpp', `Side ${side}`, { kind: 'pwr', equip: 'rpp', side })}>
          <Box p={[xEnd, y, -1.15]} s={[0.16, 0.1, 11.5]} m={M.busway} />
          <Box p={[xEnd, (y + 1.9) / 2, -6.9]} s={[0.16, y - 1.9, 0.16]} m={M.busway} />
        </Pickable>
      ))}
    </group>
  )
}
