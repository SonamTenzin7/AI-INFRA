import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { RACK_D, RACK_H, RACK_W, type RowEnd } from '../data/layout'
import { useCooling } from '../sim/useCooling'
import { useAppStore } from '../store/useAppStore'
import { flowMat } from './flow'
import { Label } from './Label'
import { M } from './materials'
import { Pickable } from './Pickable'
import { Box, Cyl, Pipe, damp } from './prims'

type V3 = [number, number, number]

const pumpBody = new THREE.MeshStandardMaterial({ color: '#2f5f8f', roughness: 0.45, metalness: 0.5 })
const motor = new THREE.MeshStandardMaterial({ color: '#3a3f46', roughness: 0.5, metalness: 0.6 })
const tank = new THREE.MeshStandardMaterial({ color: '#d8dde3', roughness: 0.4, metalness: 0.3 })
const led = {
  run: new THREE.MeshBasicMaterial({ color: '#3cff8a' }),
  standby: new THREE.MeshBasicMaterial({ color: '#ffb347' }),
  fault: new THREE.MeshBasicMaterial({ color: '#ff3b30' }),
}

/** Visual spin = real rpm × this factor (real 3,000 rpm would just look like a blur). */
const RPM_VISUAL = 0.04

/*
 * In-row CDU, schematic internal layout (front = +z):
 *  TCS return in (top, rear) → pump suction → pumps A/B (bottom) → plate HX (rear, middle)
 *  → filter (front right) → TCS supply out (top, rear).
 *  FWS enters the HX from the left and leaves via the control valve.
 */
export function Cdu({ end }: { end: RowEnd }) {
  const selected = useAppStore((s) => s.selectedCduId === end.id)
  const open = useAppStore((s) => s.selectedCduId === end.id && s.cduOpen)
  const selectCdu = useAppStore((s) => s.selectCdu)
  const toggle = useAppStore((s) => s.toggleCduDoor)
  const inspect = useAppStore((s) => s.inspect)
  const cooling = useCooling()
  const rk = `${end.pod}${end.row}`
  const row = cooling.byRow[rk]
  const door = useRef<THREE.Group>(null)
  const screenLed = row.status === 'ok' ? led.run : row.status === 'no-flow' ? led.fault : led.standby

  useFrame((_, dt) => {
    if (door.current) door.current.rotation.y = damp(door.current.rotation.y, open ? -1.85 : 0, 6, dt)
  })

  const pick = (key: string, ctx?: string) => (selected ? inspect(key, ctx ?? end.id, { kind: 'cdu', row: rk }) : selectCdu(end.id))
  const hw = RACK_W / 2
  const hd = RACK_D / 2

  return (
    <group position={end.position} rotation-y={end.rotationY}>
      <Pickable label={`In-row CDU ${end.id.replace('CDU-', '')} · ${row.loadKw.toFixed(0)} kW`} onPick={() => pick('cdu')}>
        <Box p={[0, RACK_H / 2, -hd + 0.01]} s={[RACK_W - 0.01, RACK_H, 0.02]} m={M.cabinetLight} shadow />
        <Box p={[-hw + 0.01, RACK_H / 2, 0]} s={[0.02, RACK_H, RACK_D]} m={M.cabinetLight} shadow />
        <Box p={[hw - 0.01, RACK_H / 2, 0]} s={[0.02, RACK_H, RACK_D]} m={M.cabinetLight} shadow />
        <Box p={[0, RACK_H - 0.01, 0]} s={[RACK_W, 0.02, RACK_D]} m={M.cabinetLight} />
        <Box p={[0, 0.04, 0]} s={[RACK_W, 0.08, RACK_D]} m={M.rackFrame} />
      </Pickable>

      {/* front door with status screen */}
      <group ref={door} position={[-hw, 0, hd + 0.012]}>
        <Pickable label={selected ? (open ? 'CDU door · click to close' : 'CDU door · click to open') : `In-row CDU ${end.id.replace('CDU-', '')}`} onPick={() => (selected ? toggle() : selectCdu(end.id))}>
          <Box p={[hw, RACK_H / 2, 0]} s={[RACK_W - 0.01, RACK_H - 0.04, 0.02]} m={M.cabinetLight} />
          <Box p={[hw, 1.55, 0.012]} s={[0.3, 0.2, 0.004]} m={M.screen} deco />
          <Box p={[hw + 0.2, 1.72, 0.013]} s={[0.02, 0.02, 0.004]} m={screenLed} deco />
          {Array.from({ length: 10 }, (_, i) => (
            <Box key={i} p={[hw, 0.3 + i * 0.09, 0.012]} s={[0.48, 0.03, 0.004]} m={M.cabinet} deco />
          ))}
        </Pickable>
      </group>

      {selected && (
        <group scale-x={end.row === 'B' ? -1 : 1}>
          <CduInternals rk={rk} pick={pick} />
        </group>
      )}
      {selected && !open && (
        <Label position={[0, RACK_H + 0.15, hd]} text={`CDU ${end.id.replace('CDU-', '')}`} sub="click the door to look inside" tone="part" force />
      )}
    </group>
  )
}

function CduInternals({ rk, pick }: { rk: string; pick: (key: string, ctx?: string) => void }) {
  const cooling = useCooling()
  const row = cooling.byRow[rk]
  const discs = useRef<(THREE.Object3D | null)[]>([])
  const sup = flowMat(`${rk}:cdu-sup`)
  const ret = flowMat(`${rk}:cdu-ret`)
  const fws = flowMat(`${rk}:fws`)
  const fwr = flowMat(`${rk}:fwr`)

  useFrame((_, dt) => {
    row.pumps.forEach((p, i) => {
      const d = discs.current[i]
      if (d) d.rotation.z += (p.rpm / 60) * Math.PI * 2 * RPM_VISUAL * dt
    })
  })

  const r = 0.022
  const seg = (pts: V3[], m: THREE.Material) => pts.slice(1).map((b, i) => <Pipe key={i} a={pts[i]} b={b} radius={r} m={m} />)

  return (
    <group>
      {/* pumps A / B */}
      {row.pumps.map((p, i) => {
        const x = i === 0 ? -0.13 : 0.13
        const state = !p.available ? 'FAILED' : p.running ? `running · ${p.rpm.toFixed(0)} rpm · ${p.flowLpm.toFixed(0)} L/min` : 'standby'
        return (
          <Pickable key={p.name} label={`${p.name} · ${state}`} onPick={() => pick('cdu-pump', `${p.name} · ${state}`)}>
            <Box p={[x, 0.12, 0.12]} s={[0.22, 0.04, 0.42]} m={M.steel} />
            <Cyl p={[x, 0.3, 0.02]} s={[0.085, 0.09, 0.085]} r={[Math.PI / 2, 0, 0]} m={pumpBody} />
            <Cyl p={[x, 0.3, 0.2]} s={[0.07, 0.24, 0.07]} r={[Math.PI / 2, 0, 0]} m={motor} />
            <mesh ref={(o) => (discs.current[i] = o)} position={[x, 0.3, 0.325]} material={M.steel} raycast={() => null}>
              <circleGeometry args={[0.06, 5]} />
            </mesh>
            <Box p={[x + 0.06, 0.42, 0.3]} s={[0.015, 0.015, 0.015]} m={!p.available ? led.fault : p.running ? led.run : led.standby} deco />
          </Pickable>
        )
      })}

      {/* plate heat exchanger */}
      <Pickable label={`Plate heat exchanger · ε = ${row.hx.effectiveness.toFixed(2)}`} onPick={() => pick('cdu-hx')}>
        <Box p={[-0.1, 1.35, -0.25]} s={[0.24, 0.85, 0.32]} m={M.steel} />
        {Array.from({ length: 14 }, (_, i) => (
          <Box key={i} p={[-0.1, 1.35, -0.4 + i * 0.022]} s={[0.245, 0.83, 0.004]} m={M.chassisDark} deco />
        ))}
        {[-1, 1].map((sx) => (
          <Cyl key={sx} p={[-0.1 + sx * 0.1, 1.35, -0.25]} s={[0.008, 0.95, 0.008]} m={M.steel} deco />
        ))}
      </Pickable>

      {/* filter, expansion tank, valve, controller */}
      <Pickable label="Strainer / filter" onPick={() => pick('cdu-filter')}>
        <Cyl p={[0.17, 1.0, 0.2]} s={[0.06, 0.35, 0.06]} m={M.steel} />
        <Cyl p={[0.17, 1.19, 0.2]} s={[0.07, 0.03, 0.07]} m={M.chassisDark} />
      </Pickable>
      <Pickable label={`Expansion tank · ${row.pressure.suction.toFixed(1)} bar(g) suction`} onPick={() => pick('cdu-expansion')}>
        <Cyl p={[0.15, 1.75, -0.25]} s={[0.1, 0.42, 0.1]} m={tank} />
      </Pickable>
      <Pickable label={`FWS control valve · ${row.fws.valvePct.toFixed(0)} % open`} onPick={() => pick('cdu-valve')}>
        <Box p={[-0.24, 1.95, 0.12]} s={[0.07, 0.07, 0.07]} m={M.chassisDark} />
        <Cyl p={[-0.24, 2.03, 0.12]} s={[0.03, 0.08, 0.03]} m={M.cabinetLight} />
      </Pickable>
      <Pickable label="CDU controller & sensors" onPick={() => pick('cdu-controller')}>
        <Box p={[0.17, 1.95, 0.33]} s={[0.16, 0.2, 0.06]} m={M.cabinet} />
        <Box p={[0.17, 1.97, 0.362]} s={[0.12, 0.08, 0.004]} m={M.screen} deco />
      </Pickable>

      {/* TCS return → pumps → HX (warm) */}
      <Pickable label="CDU internal piping · return side (warm)" onPick={() => pick('tcs-return', 'CDU internal return')}>
        {seg([[0, RACK_H - 0.02, -0.55], [0, 0.6, -0.55], [0, 0.3, -0.15]], ret)}
        <Pipe a={[0, 0.3, -0.15]} b={[-0.13, 0.3, -0.04]} radius={r} m={ret} />
        <Pipe a={[0, 0.3, -0.15]} b={[0.13, 0.3, -0.04]} radius={r} m={ret} />
        <Pipe a={[-0.13, 0.39, 0.02]} b={[-0.13, 0.75, -0.05]} radius={r} m={ret} />
        <Pipe a={[0.13, 0.39, 0.02]} b={[0.13, 0.75, -0.05]} radius={r} m={ret} />
        <Pipe a={[0.13, 0.75, -0.05]} b={[-0.1, 0.75, -0.05]} radius={r} m={ret} />
        <Pipe a={[-0.13, 0.75, -0.05]} b={[-0.1, 0.75, -0.05]} radius={r} m={ret} />
        {seg([[-0.1, 0.75, -0.05], [-0.1, 0.75, -0.25], [-0.1, 0.92, -0.25]], ret)}
      </Pickable>
      {/* HX → filter → TCS supply out (cool) */}
      <Pickable label="CDU internal piping · supply side (cool)" onPick={() => pick('tcs-supply', 'CDU internal supply')}>
        {seg(
          [
            [-0.1, 1.78, -0.25],
            [-0.1, 1.82, -0.25],
            [-0.1, 1.82, 0.2],
            [0.17, 1.82, 0.2],
            [0.17, 1.21, 0.2],
          ],
          sup,
        )}
        {seg(
          [
            [0.17, 0.82, 0.2],
            [0.17, 0.7, 0.2],
            [0.17, 0.7, -0.42],
            [0.17, 2.0, -0.42],
            [0, 2.0, -0.42],
            [0, RACK_H - 0.02, -0.42],
          ],
          sup,
        )}
      </Pickable>
      {/* facility water through the HX */}
      <Pickable label="Facility water through CDU" onPick={() => pick('fws-loop', 'FWS side of CDU')}>
        {seg([[-0.12, RACK_H - 0.02, 0], [-0.12, 1.7, 0], [-0.24, 1.7, 0], [-0.24, 1.7, -0.25], [-0.22, 1.7, -0.25]], fws)}
        {seg([[-0.22, 1.0, -0.25], [-0.24, 1.0, -0.25], [-0.24, 1.0, 0.12], [-0.24, 1.91, 0.12]], fwr)}
        {seg([[-0.24, 1.99, 0.12], [-0.24, 2.1, 0.12], [0.12, 2.1, 0.12], [0.12, 2.1, 0], [0.12, RACK_H - 0.02, 0]], fwr)}
      </Pickable>
    </group>
  )
}
