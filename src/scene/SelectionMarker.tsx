import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { RACK_BY_ID, RACK_D, RACK_H, RACK_W } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { Label } from './Label'
import { Box } from './prims'

const glow = new THREE.MeshBasicMaterial({ color: '#38e1ff', transparent: true, opacity: 0.9 })

/** Always mounted; moves to the selected rack (avoids remounting Html labels). */
export function SelectionMarker() {
  const rackId = useAppStore((s) => s.selectedRackId)
  const doorOpen = useAppStore((s) => s.doorOpen)
  const rack = rackId ? RACK_BY_ID.get(rackId) : undefined
  const g = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    glow.opacity = 0.55 + 0.35 * Math.sin(clock.elapsedTime * 3)
  })
  const z = RACK_D / 2 + 0.03
  const t = 0.012
  return (
    <group ref={g} visible={!!rack} position={rack?.position ?? [0, -10, 0]} rotation-y={rack?.rotationY ?? 0}>
      <Box p={[0, 0.005, z]} s={[RACK_W, t, t]} m={glow} deco />
      <Box p={[0, RACK_H, z]} s={[RACK_W, t, t]} m={glow} deco />
      <Box p={[-RACK_W / 2, RACK_H / 2, z]} s={[t, RACK_H, t]} m={glow} deco />
      <Box p={[RACK_W / 2, RACK_H / 2, z]} s={[t, RACK_H, t]} m={glow} deco />
      <Label
        position={[0, RACK_H + 0.12, z]}
        text={rack ? `Rack ${rack.label}` : ''}
        sub={doorOpen ? 'click a server to slide it out' : 'click the door to open'}
        force={!!rack}
        hidden={!rack}
        tone="part"
      />
    </group>
  )
}
