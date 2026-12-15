import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type * as THREE from 'three'
import { RACK_D, RACK_H, RACK_W, ROW_ENDS } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { Label } from './Label'
import { M } from './materials'
import { Pickable } from './Pickable'
import { Box, Cyl } from './prims'

export function Facility() {
  const inspect = useAppStore((s) => s.inspect)
  const fanRefs = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    fanRefs.current?.children.forEach((c) => (c.rotation.y += dt * 4))
  })

  return (
    <group>
      {/* ── in-row CDUs ── */}
      {ROW_ENDS.cdus.map((c) => (
        <group key={c.id} position={c.position} rotation-y={c.rotationY}>
          <Pickable label={`In-row CDU ${c.id.replace('CDU-', '')}`} onPick={() => inspect('cdu', c.id)}>
            <Box p={[0, RACK_H / 2, 0]} s={[RACK_W - 0.01, RACK_H, RACK_D]} m={M.cabinetLight} shadow />
            <Box p={[0, 1.55, RACK_D / 2 + 0.002]} s={[0.3, 0.2, 0.004]} m={M.screen} deco />
            {Array.from({ length: 10 }, (_, i) => (
              <Box key={i} p={[0, 0.3 + i * 0.09, RACK_D / 2 + 0.002]} s={[0.48, 0.03, 0.004]} m={M.cabinet} deco />
            ))}
            <Box p={[0.2, 1.72, RACK_D / 2 + 0.003]} s={[0.02, 0.02, 0.004]} m={M.ledGreen} deco />
          </Pickable>
        </group>
      ))}

      {/* ── network racks ── */}
      {ROW_ENDS.netRacks.map((n) => (
        <group key={n.id} position={n.position} rotation-y={n.rotationY}>
          <Pickable label={`Network rack ${n.id.replace('NET-', '')} · compute-fabric leaf switches`} onPick={() => inspect('network-rack', n.id)}>
            <Box p={[0, RACK_H / 2, 0]} s={[RACK_W - 0.01, RACK_H, RACK_D]} m={M.rackPanel} shadow />
            {Array.from({ length: 8 }, (_, i) => (
              <group key={i}>
                <Box p={[0, 0.6 + i * 0.16, RACK_D / 2 + 0.002]} s={[0.46, 0.085, 0.004]} m={M.bezel} deco />
                {Array.from({ length: 6 }, (_, k) => (
                  <Box key={k} p={[-0.18 + k * 0.07, 0.6 + i * 0.16, RACK_D / 2 + 0.005]} s={[0.012, 0.006, 0.002]} m={M.ledBlue} deco />
                ))}
              </group>
            ))}
          </Pickable>
        </group>
      ))}

      {/* ── electrical room ── */}
      <Pickable label="LV switchgear lineup (A/B)" onPick={() => inspect('switchgear')}>
        {Array.from({ length: 6 }, (_, k) => (
          <group key={k}>
            <Box p={[6.9, 1.1, -6.375 + k * 0.85]} s={[0.95, 2.2, 0.82]} m={M.cabinetLight} shadow />
            <Box p={[7.38, 1.5, -6.375 + k * 0.85]} s={[0.01, 0.12, 0.2]} m={M.screen} deco />
            <Box p={[7.38, 0.9, -6.375 + k * 0.85]} s={[0.01, 0.3, 0.3]} m={M.cabinet} deco />
          </group>
        ))}
      </Pickable>
      <Label position={[6.9, 2.6, -4]} text="Switchgear" tone="part" hall />
      <Pickable label="UPS modules (double conversion)" onPick={() => inspect('ups')}>
        {[-6.3, -5.35, -4.4].map((z) => (
          <group key={z}>
            <Box p={[10, 1, z]} s={[1.1, 2, 0.9]} m={M.cabinet} shadow />
            <Box p={[9.44, 1.45, z]} s={[0.01, 0.2, 0.3]} m={M.screen} deco />
          </group>
        ))}
      </Pickable>
      <Label position={[10, 2.4, -5.35]} text="UPS" tone="part" hall />
      <Pickable label="UPS battery cabinets (Li-ion)" onPick={() => inspect('battery')}>
        {[-3.5, -2.75, -2.0].map((z) => (
          <group key={z}>
            <Box p={[10, 1, z]} s={[1.0, 2, 0.7]} m={M.cabinet} shadow />
            <Box p={[9.49, 1.7, z]} s={[0.01, 0.05, 0.05]} m={M.ledGreen} deco />
          </group>
        ))}
      </Pickable>
      <Label position={[10, 2.4, -2.75]} text="Batteries" tone="part" hall />
      <Pickable label="Floor PDU / RPP" onPick={() => inspect('rpp')}>
        <Box p={[8.4, 0.95, -6.9]} s={[0.9, 1.9, 0.9]} m={M.cabinetLight} shadow />
      </Pickable>
      <Label position={[8.4, 2.2, -6.9]} text="PDU / RPP" tone="part" hall />

      {/* ── mechanical room ── */}
      <Pickable label="Facility water pumps (N+1)" onPick={() => inspect('facility-pumps')}>
        {[7.0, 8.05, 9.1].map((x) => (
          <group key={x}>
            <Box p={[x, 0.15, 2.5]} s={[0.9, 0.3, 0.9]} m={M.concrete} shadow />
            <Cyl p={[x, 0.6, 2.5]} s={[0.22, 0.6, 0.22]} m={M.equipmentGreen} shadow />
            <Cyl p={[x, 1.1, 2.5]} s={[0.18, 0.4, 0.18]} m={M.steel} />
          </group>
        ))}
      </Pickable>
      <Label position={[8.05, 1.7, 2.5]} text="Facility pumps" tone="part" hall />
      <Pickable label="Trim chiller" onPick={() => inspect('chiller')}>
        <Box p={[8.3, 0.95, 5.35]} s={[2.6, 1.9, 1.6]} m={M.cabinetLight} shadow />
        <Cyl p={[7.6, 1.2, 5.35]} s={[0.3, 1.8, 0.3]} r={[0, 0, Math.PI / 2]} m={M.steel} />
      </Pickable>
      <Label position={[8.3, 2.2, 5.35]} text="Trim chiller" tone="part" hall />
      <Pickable label="Facility water loop · buffer / expansion tank" onPick={() => inspect('fws-loop')}>
        <Cyl p={[10.3, 1.1, 5.35]} s={[0.45, 2.2, 0.45]} m={M.fws} shadow />
      </Pickable>

      {/* ── utility yard ── */}
      <Pickable label="Utility transformers (2N)" onPick={() => inspect('transformer')}>
        {[-5.3, -2.7].map((z) => (
          <group key={z}>
            <Box p={[14, 0.1, z]} s={[2, 0.2, 2]} m={M.concrete} shadow />
            <Box p={[14, 1.1, z]} s={[1.4, 1.8, 1.2]} m={M.equipmentGreen} shadow />
            {Array.from({ length: 7 }, (_, k) => (
              <Box key={k} p={[14.75, 1.0, z - 0.45 + k * 0.15]} s={[0.12, 1.4, 0.02]} m={M.equipmentGreen} deco />
            ))}
            <Cyl p={[13.8, 2.2, z]} s={[0.05, 0.4, 0.05]} m={M.steel} />
            <Cyl p={[14.2, 2.2, z]} s={[0.05, 0.4, 0.05]} m={M.steel} />
          </group>
        ))}
      </Pickable>
      <Label position={[14, 2.7, -4]} text="Transformers" tone="part" hall />
      <Pickable label="Standby generator" onPick={() => inspect('generator')}>
        <Box p={[18, 1.25, -4.1]} s={[2.6, 2.5, 4.8]} m={M.cabinetLight} shadow />
        <Cyl p={[18.6, 2.9, -5.6]} s={[0.12, 0.8, 0.12]} m={M.steel} />
      </Pickable>
      <Label position={[18, 3.2, -4.1]} text="Generator" tone="part" hall />
      <Pickable label="Dry coolers (heat rejection)" onPick={() => inspect('dry-cooler')}>
        {[14.3, 16.7, 19.1].map((x) => (
          <group key={x}>
            <Box p={[x, 1.1, 4.3]} s={[2.0, 2.2, 4.2]} m={M.steel} shadow />
            <Box p={[x, 2.21, 4.3]} s={[1.9, 0.02, 4.1]} m={M.fan} deco />
          </group>
        ))}
      </Pickable>
      <group ref={fanRefs}>
        {[14.3, 16.7, 19.1].flatMap((x) =>
          [3.1, 4.3, 5.5].map((z) => (
            <mesh key={`${x}${z}`} position={[x, 2.24, z]} rotation-x={-Math.PI / 2} material={M.steel} raycast={() => null}>
              <circleGeometry args={[0.5, 6]} />
            </mesh>
          )),
        )}
      </group>
      <Label position={[16.7, 3.0, 4.3]} text="Dry coolers" tone="part" hall />
    </group>
  )
}
