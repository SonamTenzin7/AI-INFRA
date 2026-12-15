import { CDU_X, NET_X, PODS, RACKS, RACK_H, rackLocalToWorld } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { M } from './materials'
import { Pickable } from './Pickable'
import { Box, Pipe } from './prims'

type V3 = [number, number, number]
const HEADER_Y = 2.5
const R_HEADER = 0.045

const rows = PODS.flatMap((p) =>
  (['A', 'B'] as const).map((row) => {
    const f = row === 'A' ? 1 : -1 // front direction (z sign)
    const z = row === 'A' ? p.z - 1.2 : p.z + 1.2
    return { key: `${p.id}${row}`, pod: p.id, row, f, z, zSup: z - f * 0.42, zRet: z - f * 0.64 }
  }),
)

export function Overhead() {
  const inspect = useAppStore((s) => s.inspect)
  const x0 = CDU_X
  const x1 = NET_X - 0.3

  return (
    <group>
      {rows.map((r) => {
        const racks = RACKS.filter((k) => k.pod === r.pod && k.row === r.row)
        return (
          <group key={r.key}>
            {/* TCS supply header + drops */}
            <Pickable label="TCS supply header (to racks)" onPick={() => inspect('tcs-supply', `Pod ${r.pod} row ${r.row}`)}>
              <Pipe a={[x0, HEADER_Y, r.zSup]} b={[x1, HEADER_Y, r.zSup]} radius={R_HEADER} m={M.supply} />
              <Pipe a={[x0, RACK_H, r.zSup]} b={[x0, HEADER_Y, r.zSup]} radius={R_HEADER} m={M.supply} />
              {racks.map((k) => {
                const top = rackLocalToWorld(k, [-0.17, RACK_H - 0.05, -0.53]).toArray() as V3
                const up: V3 = [top[0], HEADER_Y, top[2]]
                return (
                  <group key={k.id}>
                    <Pipe a={top} b={up} radius={0.02} m={M.supply} />
                    <Pipe a={up} b={[top[0], HEADER_Y, r.zSup]} radius={0.02} m={M.supply} />
                  </group>
                )
              })}
            </Pickable>
            {/* TCS return header + drops */}
            <Pickable label="TCS return header (to CDU)" onPick={() => inspect('tcs-return', `Pod ${r.pod} row ${r.row}`)}>
              <Pipe a={[x0, HEADER_Y + 0.12, r.zRet]} b={[x1, HEADER_Y + 0.12, r.zRet]} radius={R_HEADER} m={M.ret} />
              <Pipe a={[x0, RACK_H, r.zRet]} b={[x0, HEADER_Y + 0.12, r.zRet]} radius={R_HEADER} m={M.ret} />
              {racks.map((k) => {
                const top = rackLocalToWorld(k, [0.17, RACK_H - 0.05, -0.53]).toArray() as V3
                const up: V3 = [top[0], HEADER_Y + 0.12, top[2]]
                return (
                  <group key={k.id}>
                    <Pipe a={top} b={up} radius={0.02} m={M.ret} />
                    <Pipe a={up} b={[top[0], HEADER_Y + 0.12, r.zRet]} radius={0.02} m={M.ret} />
                  </group>
                )
              })}
            </Pickable>
            {/* facility water from CDU to mechanical room */}
            <Pickable label="Facility water (FWS / FWR) to CDU" onPick={() => inspect('fws-loop')}>
              <Pipe a={[x0 - 0.12, RACK_H, r.z]} b={[x0 - 0.12, 3.3, r.z]} radius={0.05} m={M.fws} />
              <Pipe a={[x0 + 0.12, RACK_H, r.z]} b={[x0 + 0.12, 3.45, r.z]} radius={0.05} m={M.fwr} />
              <Pipe a={[x0 - 0.12, 3.3, r.z]} b={[8.2, 3.3, r.z]} radius={0.05} m={M.fws} />
              <Pipe a={[x0 + 0.12, 3.45, r.z]} b={[8.45, 3.45, r.z]} radius={0.05} m={M.fwr} />
            </Pickable>
            {/* busway */}
            <Pickable label="Overhead busway + tap-off boxes" onPick={() => inspect('busway', `Pod ${r.pod} row ${r.row}`)}>
              <Box p={[(x0 + 8.4) / 2, 2.95, r.z - r.f * 0.15]} s={[8.4 - x0, 0.1, 0.16]} m={M.busway} />
              {racks.map((k) => (
                <group key={k.id}>
                  <Box p={[k.position[0], 2.78, r.z - r.f * 0.15]} s={[0.16, 0.22, 0.12]} m={M.busway} />
                  <Box p={[k.position[0], (RACK_H + 2.67) / 2, r.z - r.f * 0.15]} s={[0.02, 2.67 - RACK_H, 0.02]} m={M.port} deco />
                </group>
              ))}
            </Pickable>
            {/* fibre tray */}
            <Pickable label="Fibre tray (compute fabric)" onPick={() => inspect('fiber-tray')}>
              <Box p={[(x0 + NET_X) / 2, 2.6, r.z + r.f * 0.3]} s={[NET_X - x0 + 0.6, 0.015, 0.3]} m={M.tray} />
              <Box p={[(x0 + NET_X) / 2, 2.64, r.z + r.f * 0.3 + 0.15]} s={[NET_X - x0 + 0.6, 0.08, 0.01]} m={M.tray} />
              <Box p={[(x0 + NET_X) / 2, 2.64, r.z + r.f * 0.3 - 0.15]} s={[NET_X - x0 + 0.6, 0.08, 0.01]} m={M.tray} />
            </Pickable>
          </group>
        )
      })}

      {/* facility water mains: hall → mech room → yard dry coolers */}
      <Pickable label="Facility water mains" onPick={() => inspect('fws-loop')}>
        <Pipe a={[8.2, 3.3, -4.2]} b={[8.2, 3.3, 4.2]} radius={0.08} m={M.fws} />
        <Pipe a={[8.45, 3.45, -4.2]} b={[8.45, 3.45, 4.2]} radius={0.08} m={M.fwr} />
        <Pipe a={[8.05, 1.3, 2.5]} b={[8.05, 3.3, 2.5]} radius={0.07} m={M.fws} />
        <Pipe a={[8.2, 3.3, 0.3]} b={[16.7, 3.3, 0.3]} radius={0.08} m={M.fws} />
        <Pipe a={[8.45, 3.45, -0.3]} b={[16.7, 3.45, -0.3]} radius={0.08} m={M.fwr} />
        <Pipe a={[16.7, 3.3, 0.3]} b={[16.7, 3.3, 2.2]} radius={0.08} m={M.fws} />
        <Pipe a={[16.7, 3.45, -0.3]} b={[16.9, 3.45, 2.2]} radius={0.08} m={M.fwr} />
        <Pipe a={[16.7, 3.3, 2.2]} b={[16.7, 2.2, 2.2]} radius={0.08} m={M.fws} />
        <Pipe a={[16.9, 3.45, 2.2]} b={[16.9, 2.2, 2.2]} radius={0.08} m={M.fwr} />
      </Pickable>
      {/* busway collector to RPP */}
      <Pickable label="Busway feeder from floor PDU" onPick={() => inspect('busway')}>
        <Box p={[8.4, 2.95, -1.25]} s={[0.16, 0.1, 11.3]} m={M.busway} />
        <Box p={[8.4, 2.4, -6.9]} s={[0.16, 1.1, 0.16]} m={M.busway} />
      </Pickable>
    </group>
  )
}
