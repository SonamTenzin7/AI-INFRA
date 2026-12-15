import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RACK_BY_ID, RACK_H, ROW_ENDS, rackLocalToWorld } from '../data/layout'
import { useSim } from '../sim/engine'

const RED = new THREE.Color('#ff3b30')
const AMBER = new THREE.Color('#ffb347')

/** Pulsing beacon above every rack / CDU with an active alarm, and a coolant puddle under a leaking rack. */
export function AlarmBeacons() {
  const active = useSim((s) => s.snap.alarms.active)
  const rows = useSim((s) => s.snap.rows)
  const spots = useMemo(() => {
    const m = new Map<string, { pos: [number, number, number]; crit: boolean; unack: boolean }>()
    for (const a of active) {
      if (a.clearedT !== null || !a.location || a.location.kind === 'power' || a.location.kind === 'plant') continue
      const loc = a.location
      const base = loc.kind === 'rack' ? RACK_BY_ID.get(loc.id) : ROW_ENDS.cdus.find((c) => c.id === loc.id)
      if (!base) continue
      const pos = rackLocalToWorld(base, [0, RACK_H + 0.12, 0.45]).toArray() as [number, number, number]
      const prev = m.get(loc.id)
      m.set(loc.id, { pos, crit: (prev?.crit ?? false) || a.severity === 'critical', unack: (prev?.unack ?? false) || a.ackT === null })
    }
    return [...m.entries()]
  }, [active])
  const puddles = rows.filter((r) => r.leakedL > 0.05 && r.leakRackId).map((r) => ({ id: r.leakRackId!, litres: r.leakedL }))

  return (
    <group>
      {spots.map(([id, s]) => (
        <Beacon key={id} pos={s.pos} crit={s.crit} pulse={s.unack} />
      ))}
      {puddles.map((p) => (
        <Puddle key={p.id} rackId={p.id} litres={p.litres} />
      ))}
    </group>
  )
}

function Beacon({ pos, crit, pulse }: { pos: [number, number, number]; crit: boolean; pulse: boolean }) {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: crit ? RED : AMBER, transparent: true, toneMapped: false }), [crit])
  // no real light: adding/removing lights forces shader recompiles. A halo shell reads as glow instead.
  const halo = useMemo(() => new THREE.MeshBasicMaterial({ color: crit ? RED : AMBER, transparent: true, depthWrite: false, toneMapped: false }), [crit])
  const shell = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    const k = pulse ? 0.5 + 0.5 * Math.sin(clock.elapsedTime * 6) : 0.6
    mat.opacity = 0.55 + 0.45 * k
    halo.opacity = 0.25 * k
    shell.current?.scale.setScalar(1 + 0.6 * k)
  })
  return (
    <group position={pos}>
      <mesh material={mat} raycast={() => null}>
        <cylinderGeometry args={[0.05, 0.06, 0.1, 12]} />
      </mesh>
      <mesh ref={shell} material={halo} raycast={() => null}>
        <sphereGeometry args={[0.12, 16, 12]} />
      </mesh>
    </group>
  )
}

const puddleMat = new THREE.MeshStandardMaterial({ color: '#6fb7ff', transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0.1 })

/** Spread of the leaked coolant: ~2 mm film, so area ≈ V / 0.002 m (capped to the aisle). */
function Puddle({ rackId, litres }: { rackId: string; litres: number }) {
  const rack = RACK_BY_ID.get(rackId)
  if (!rack) return null
  const area = litres / 1000 / 0.002
  const r = Math.min(1.1, Math.sqrt(area / Math.PI))
  const p = rackLocalToWorld(rack, [0, 0.006, -0.75]).toArray() as [number, number, number]
  return (
    <mesh position={p} rotation-x={-Math.PI / 2} material={puddleMat} raycast={() => null}>
      <circleGeometry args={[r, 32]} />
    </mesh>
  )
}
