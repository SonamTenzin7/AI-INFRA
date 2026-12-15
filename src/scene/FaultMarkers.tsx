import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { RACK_BY_ID, RACK_D, ROW_ENDS, SERVER_D, SERVER_W, SERVER_Z_IN, U, U_BASE, rackLocalToWorld, type RowEnd, type RackDef } from '../data/layout'
import { useSim } from '../sim/engine'
import { useAppStore } from '../store/useAppStore'
import { Label } from './Label'

const red = new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.85, toneMapped: false })
const ghost = new THREE.MeshStandardMaterial({ color: '#d9a441', transparent: true, opacity: 0.55, emissive: '#5a1a10', roughness: 0.6 })
const edge = new THREE.LineBasicMaterial({ color: '#ff3b30', toneMapped: false })
const okLamp = new THREE.MeshBasicMaterial({ color: '#2fbf71', toneMapped: false })
const boxGeo = new THREE.BoxGeometry(1, 1, 1)
const edgeGeo = new THREE.EdgesGeometry(boxGeo)
const noRay = () => null

/**
 * Physical evidence of injected faults that alarm beacons do not already show:
 * unplanned servers, failed switches, a restricted rack hose, failed chillers.
 */
export function FaultMarkers() {
  const f = useAppStore((s) => s.faults)
  const chAvail = useSim((s) => s.snap.plant.chAvail)
  const chTotal = useSim((s) => s.snap.plant.chTotal)
  // pulse shared by every red marker
  useFrame(({ clock }) => {
    red.opacity = 0.55 + 0.4 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 5))
  })
  const extra = useMemo(() => Object.entries(f.extraServers).filter(([, n]) => n > 0), [f.extraServers])
  return (
    <group>
      {extra.map(([id, n]) => {
        const rack = RACK_BY_ID.get(id)
        return rack ? <ExtraServers key={id} rack={rack} n={n} /> : null
      })}
      {f.switchDown.map((id) => (id.startsWith('leaf:') ? <LeafDown key={id} row={id.slice(5)} /> : <TorDown key={id} rackId={id.replace(/-TOR$/, '')} />))}
      {Object.entries(f.blockRack)
        .filter(([, b]) => b > 0)
        .map(([id]) => {
          const rack = RACK_BY_ID.get(id)
          return rack ? <Blockage key={id} rack={rack} /> : null
        })}
      <ChillerLamps avail={chAvail} total={chTotal} />
    </group>
  )
}

function local(rack: { position: [number, number, number]; rotationY: number }, p: [number, number, number]) {
  return rackLocalToWorld(rack, p).toArray() as [number, number, number]
}

function ExtraServers({ rack, n }: { rack: RackDef; n: number }) {
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const u = 35 + i * 4
        const y = U_BASE + (u - 1) * U + 2 * U
        const pos = local(rack, [0, y, SERVER_Z_IN])
        return (
          <group key={i} position={pos} rotation-y={rack.rotationY}>
            <mesh geometry={boxGeo} material={ghost} scale={[SERVER_W, 4 * U * 0.96, SERVER_D]} raycast={noRay} />
            <lineSegments geometry={edgeGeo} material={edge} scale={[SERVER_W + 0.004, 4 * U, SERVER_D + 0.004]} raycast={noRay} />
          </group>
        )
      })}
      <Label position={local(rack, [0, U_BASE + 42 * U + 0.12, RACK_D / 2 + 0.05])} text={`+${n} unplanned server${n > 1 ? 's' : ''}`} tone="part" force />
    </group>
  )
}

function TorDown({ rackId }: { rackId: string }) {
  const rack = RACK_BY_ID.get(rackId)
  if (!rack) return null
  const y = U_BASE + 44 * U + U / 2
  return (
    <group position={local(rack, [0, y, RACK_D / 2 - 0.02])} rotation-y={rack.rotationY}>
      <mesh geometry={boxGeo} material={red} scale={[SERVER_W + 0.01, U * 1.1, 0.03]} raycast={noRay} />
    </group>
  )
}

function LeafDown({ row }: { row: string }) {
  const end: RowEnd | undefined = ROW_ENDS.netRacks.find((r) => `${r.pod}${r.row}` === row)
  if (!end) return null
  return (
    <group>
      <group position={local(end, [0, 1.3, RACK_D / 2 + 0.01])} rotation-y={end.rotationY}>
        <mesh geometry={boxGeo} material={red} scale={[0.46, 0.18, 0.03]} raycast={noRay} />
      </group>
      <Label position={local(end, [0, 2.45, 0.3])} text="Leaf switch DOWN" tone="part" force />
    </group>
  )
}

function Blockage({ rack }: { rack: RackDef }) {
  // rack supply drop enters at the rear top (hot-aisle side, local −z)
  const pos = local(rack, [-0.12, 2.0, -RACK_D / 2 + 0.06])
  return (
    <group position={pos}>
      <mesh material={red} rotation-x={Math.PI / 2} raycast={noRay}>
        <torusGeometry args={[0.07, 0.014, 8, 24]} />
      </mesh>
      <Label position={[0, 0.2, 0]} text="Restricted supply" tone="part" force />
    </group>
  )
}

function ChillerLamps({ avail, total }: { avail: number; total: number }) {
  // two status lamps on the trim-chiller cabinet (see Facility.tsx: centre [8.3, 0.95, 5.35])
  return (
    <group>
      {Array.from({ length: total }, (_, i) => (
        <mesh key={i} position={[total === 1 ? 8.3 : 7.7 + (i * 1.2) / (total - 1), 1.55, 4.52]} material={i < avail ? okLamp : red} raycast={noRay}>
          <sphereGeometry args={[0.06, 12, 8]} />
        </mesh>
      ))}
    </group>
  )
}
