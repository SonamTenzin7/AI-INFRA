import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { RACK_D, RACK_H, RACK_W, ROW_ENDS } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { Label } from './Label'
import { M } from './materials'
import { Pickable } from './Pickable'
import { Box, Cyl } from './prims'
import { Cdu } from './Cdu'
import { genRunning, pwrLamp } from './PowerSync'
import { useSim } from '../sim/engine'
import type { PowerEquip } from '../sim/probe'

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
        <Cdu key={c.id} end={c} />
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

      <ElectricalRoom />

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
      <Pickable label="Trim chillers (2 × 2 MW, lamps show status)" onPick={() => inspect('chiller')}>
        <Box p={[8.3, 0.95, 5.35]} s={[2.6, 1.9, 1.6]} m={M.cabinetLight} shadow />
        <Cyl p={[7.6, 1.2, 5.35]} s={[0.3, 1.8, 0.3]} r={[0, 0, Math.PI / 2]} m={M.steel} />
      </Pickable>
      <Label position={[8.3, 2.2, 5.35]} text="Trim chillers (2)" tone="part" hall />
      <Pickable label="Facility water loop · buffer / expansion tank" onPick={() => inspect('fws-loop')}>
        <Cyl p={[10.3, 1.1, 5.35]} s={[0.45, 2.2, 0.45]} m={M.fws} shadow />
      </Pickable>

      <UtilityYard />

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

type S = 'A' | 'B'
const SIDES2: S[] = ['A', 'B']

function usePick() {
  const inspect = useAppStore((s) => s.inspect)
  return (key: string, equip: PowerEquip, side: S) => inspect(key, `Side ${side}`, { kind: 'pwr', equip, side })
}

/** Status lamp facing +x or −x */
function Lamp({ p, k }: { p: [number, number, number]; k: string }) {
  return <Box p={p} s={[0.012, 0.05, 0.05]} m={pwrLamp(k)} deco />
}

/* LV boards A/B, UPS A/B with batteries, output PDUs A/B. Layout is schematic. */
function ElectricalRoom() {
  const pick = usePick()
  const socRefs = useRef<(THREE.Mesh | null)[]>([])
  useFrame(() => {
    const sides = useSim.getState().snap.power.sides
    socRefs.current.forEach((m, i) => {
      if (!m) return
      const soc = Math.max(0.02, sides[i >> 1].soc)
      m.scale.y = soc
      m.position.y = 0.5 + 0.6 * soc
    })
  })
  const lv = { A: [-6.375, -5.525, -4.675], B: [-3.825, -2.975, -2.125] }
  const ups = { A: -6.35, B: -3.85 }
  const bat = { A: [-5.5, -4.85], B: [-3.0, -2.35] }
  return (
    <group>
      {SIDES2.map((side, si) => (
        <group key={side}>
          <Pickable label={`LV switchboard ${side} + ATS (utility / generator)`} onPick={() => pick('switchgear', 'lv', side)}>
            {lv[side].map((z) => (
              <group key={z}>
                <Box p={[6.9, 1.1, z]} s={[0.95, 2.2, 0.82]} m={M.cabinetLight} shadow />
                <Box p={[7.38, 1.5, z]} s={[0.01, 0.12, 0.2]} m={M.screen} deco />
                <Box p={[7.38, 0.9, z]} s={[0.01, 0.3, 0.3]} m={M.cabinet} deco />
              </group>
            ))}
            <Lamp p={[7.39, 1.8, lv[side][1]]} k={`lv:${side}`} />
          </Pickable>
          <Label position={[6.9, 2.6, lv[side][1]]} text={`LV-${side}`} tone="part" hall />

          <Pickable label={`UPS-${side} (double conversion, modular)`} onPick={() => pick('ups', 'ups', side)}>
            <Box p={[10, 1, ups[side]]} s={[1.1, 2, 0.9]} m={M.cabinet} shadow />
            <Box p={[9.44, 1.45, ups[side]]} s={[0.01, 0.2, 0.3]} m={M.screen} deco />
            <Lamp p={[9.44, 1.7, ups[side]]} k={`ups:${side}`} />
          </Pickable>
          <Label position={[10, 2.4, ups[side]]} text={`UPS-${side}`} tone="part" hall />

          <Pickable label={`UPS-${side} battery cabinets (Li-ion)`} onPick={() => pick('battery', 'battery', side)}>
            {bat[side].map((z, k) => (
              <group key={z}>
                <Box p={[10, 1, z]} s={[1.0, 2, 0.6]} m={M.cabinet} shadow />
                {/* state-of-charge gauge */}
                <Box p={[9.495, 1.1, z]} s={[0.006, 1.24, 0.1]} m={M.port} deco />
                <mesh ref={(m) => void (socRefs.current[si * 2 + k] = m)} position={[9.49, 1.1, z]} raycast={() => null} material={pwrLamp(`bat:${side}`)}>
                  <boxGeometry args={[0.008, 1.2, 0.07]} />
                </mesh>
              </group>
            ))}
          </Pickable>
          <Label position={[10, 2.4, (bat[side][0] + bat[side][1]) / 2]} text={`Battery ${side}`} tone="part" hall />

          <Pickable label={`Output PDU-${side} (feeds the ${side} busways)`} onPick={() => pick('rpp', 'rpp', side)}>
            <Box p={[side === 'A' ? 8.1 : 8.7, 0.95, -6.9]} s={[0.5, 1.9, 0.9]} m={M.cabinetLight} shadow />
            <Lamp p={[side === 'A' ? 8.1 : 8.7, 1.6, -6.44]} k={`rpp:${side}`} />
          </Pickable>
        </group>
      ))}
      <Label position={[8.4, 2.2, -6.9]} text="PDU A / B" tone="part" hall />
    </group>
  )
}

/* MV incomers, transformers and generators, one set per side. */
function UtilityYard() {
  const pick = usePick()
  const fans = useRef<(THREE.Group | null)[]>([])
  const smoke = useRef<(THREE.Mesh | null)[]>([])
  useFrame((st, dt) => {
    SIDES2.forEach((side, i) => {
      const on = genRunning(side)
      const f = fans.current[i]
      if (f && on) f.rotation.x += dt * 14
      const m = smoke.current[i]
      if (m) {
        m.visible = on
        const ph = (st.clock.elapsedTime * 0.8 + i * 0.5) % 1
        m.position.y = 3.3 + ph * 1.2
        m.scale.setScalar(0.15 + ph * 0.45)
        ;(m.material as THREE.MeshBasicMaterial).opacity = 0.35 * (1 - ph)
      }
    })
  })
  const z = { A: -5.3, B: -2.7 }
  return (
    <group>
      {SIDES2.map((side, i) => (
        <group key={side}>
          <Pickable label={`Utility MV incomer ${side} (11 kV ring main unit)`} onPick={() => pick('utility-feed', 'utility', side)}>
            <Box p={[15.8, 0.8, z[side]]} s={[0.5, 1.6, 0.9]} m={M.cabinetLight} shadow />
            <Lamp p={[15.54, 1.3, z[side]]} k={`util:${side}`} />
          </Pickable>
          <Pickable label={`Transformer TX-${side} (11 kV / 415 V, 5 MVA)`} onPick={() => pick('transformer', 'tx', side)}>
            <Box p={[14, 0.1, z[side]]} s={[2, 0.2, 2]} m={M.concrete} shadow />
            <Box p={[14, 1.1, z[side]]} s={[1.4, 1.8, 1.2]} m={M.equipmentGreen} shadow />
            {Array.from({ length: 7 }, (_, k) => (
              <Box key={k} p={[14.75, 1.0, z[side] - 0.45 + k * 0.15]} s={[0.12, 1.4, 0.02]} m={M.equipmentGreen} deco />
            ))}
            <Cyl p={[13.8, 2.2, z[side]]} s={[0.05, 0.4, 0.05]} m={M.steel} />
            <Cyl p={[14.2, 2.2, z[side]]} s={[0.05, 0.4, 0.05]} m={M.steel} />
            <Lamp p={[13.29, 1.6, z[side]]} k={`tx:${side}`} />
          </Pickable>
          <Label position={[14, 2.7, z[side]]} text={`TX-${side}`} tone="part" hall />
          <Pickable label={`Standby generator G-${side} (5 MW)`} onPick={() => pick('generator', 'gen', side)}>
            <Box p={[18, 1.15, z[side]]} s={[2.6, 2.3, 2.0]} m={M.cabinetLight} shadow />
            <Box p={[16.69, 1.3, z[side]]} s={[0.02, 1.5, 1.5]} m={M.fan} deco />
            <Cyl p={[18.7, 2.75, z[side] - 0.5]} s={[0.12, 0.9, 0.12]} m={M.steel} />
            <Lamp p={[16.68, 2.15, z[side] + 0.6]} k={`gen:${side}`} />
          </Pickable>
          <group ref={(g) => void (fans.current[i] = g)} position={[16.67, 1.3, z[side]]}>
            {[0, 1, 2].map((k) => (
              <mesh key={k} rotation-x={(k * Math.PI) / 3} raycast={() => null} material={M.steel}>
                <boxGeometry args={[0.01, 1.3, 0.12]} />
              </mesh>
            ))}
          </group>
          <mesh ref={(m) => void (smoke.current[i] = m)} position={[18.7, 3.3, z[side] - 0.5]} raycast={() => null} visible={false}>
            <sphereGeometry args={[1, 10, 8]} />
            <meshBasicMaterial color="#9aa1a8" transparent opacity={0.3} depthWrite={false} />
          </mesh>
          <Label position={[18, 3.0, z[side]]} text={`Generator ${side}`} tone="part" hall />
        </group>
      ))}
    </group>
  )
}
