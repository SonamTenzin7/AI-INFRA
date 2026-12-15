import { CDU_X, NET_X, PODS, RACKS, RACK_H } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { Label } from './Label'
import { M, noRay } from './materials'
import { hallTextures } from './textures'
import { Pickable } from './Pickable'
import { Box } from './prims'
import * as THREE from 'three'

const coldMat = new THREE.MeshBasicMaterial({ color: '#2f7de1', transparent: true, opacity: 0.05, depthWrite: false })
const hotMat = new THREE.MeshBasicMaterial({ color: '#e0582f', transparent: true, opacity: 0.04, depthWrite: false })

const AISLE_X0 = CDU_X - 0.3
const AISLE_X1 = NET_X + 0.3
const AISLE_W = AISLE_X1 - AISLE_X0
const AISLE_CX = (AISLE_X0 + AISLE_X1) / 2
const tex = typeof document !== 'undefined' ? hallTextures([11.8, 15], [AISLE_X1 - AISLE_X0, 1.2]) : null
const itFloor = new THREE.MeshStandardMaterial({ map: tex?.floor ?? null, color: '#ffffff', roughness: 0.55, metalness: 0.02 })
const perfFloor = new THREE.MeshStandardMaterial({ map: tex?.perf ?? null, color: '#ffffff', roughness: 0.6, metalness: 0.2 })
const plantFloor = new THREE.MeshStandardMaterial({ map: tex?.epoxy ?? null, color: '#ffffff', roughness: 0.7, metalness: 0.02 })
const WALL_H = 4.2

export function Hall() {
  const inspect = useAppStore((s) => s.inspect)
  useAppStore((s) => s.hallVersion) // pod labels follow the built layout
  const podSub = (id: number) => {
    const n = RACKS.filter((r) => r.pod === id).length
    return `${PODS.find((p) => p.id === id)!.name.replace(/^Pod \d+ · /, '')} · ${n} rack${n === 1 ? '' : 's'}`
  }
  return (
    <group>
      {/* site ground + building slab */}
      <Box p={[7, -0.06, 0]} s={[60, 0.1, 40]} m={M.yard} deco shadow />
      <Box p={[2.7, -0.005, 0]} s={[17.8, 0.01, 15]} m={plantFloor} deco shadow />
      {/* IT room: 600 mm raised-floor tiles; perforated supply tiles along the cold aisles */}
      <mesh position={[-0.3, 0.003, 0]} rotation-x={-Math.PI / 2} material={itFloor} receiveShadow raycast={noRay}>
        <planeGeometry args={[11.8, 15]} />
      </mesh>
      {PODS.map((p) => (
        <mesh key={p.id} position={[AISLE_CX, 0.0035, p.z]} rotation-x={-Math.PI / 2} material={perfFloor} receiveShadow raycast={noRay}>
          <planeGeometry args={[AISLE_W, 1.2]} />
        </mesh>
      ))}
      {/* white wall bases (skirting) so the building reads as solid at floor level */}
      <Box p={[-0.3, 0.06, -7.45]} s={[11.8, 0.12, 0.04]} m={M.skirting} deco />
      <Box p={[-0.3, 0.06, 7.45]} s={[11.8, 0.12, 0.04]} m={M.skirting} deco />
      <Box p={[-6.15, 0.06, 0]} s={[0.04, 0.12, 15]} m={M.skirting} deco />
      {/* building columns */}
      {[-6.1, 5.55].flatMap((x) => [-7.4, 0, 7.4].map((z) => <Box key={`${x}${z}`} p={[x, WALL_H / 2, z]} s={[0.3, WALL_H, 0.3]} m={M.paint} deco shadow />))}

      {/* aisles (clickable floor zones) */}
      {PODS.map((p) => (
        <Pickable key={p.id} label={`Cold aisle · ${p.name}`} onPick={() => inspect('cold-aisle', p.name)}>
          <mesh position={[AISLE_CX, 0.004, p.z]} rotation-x={-Math.PI / 2} material={coldMat}>
            <planeGeometry args={[AISLE_W, 1.2]} />
          </mesh>
        </Pickable>
      ))}
      {[
        [0, 2.4],
        [-6.15, 2.7],
        [6.15, 2.7],
      ].map(([z, d]) => (
        <Pickable key={z} label="Hot aisle / service aisle" onPick={() => inspect('hot-aisle')}>
          <mesh position={[AISLE_CX, 0.004, z]} rotation-x={-Math.PI / 2} material={hotMat}>
            <planeGeometry args={[AISLE_W, d]} />
          </mesh>
        </Pickable>
      ))}

      {/* cold-aisle containment: roof + end doors */}
      {PODS.map((p) => (
        <group key={p.id}>
          <Box p={[AISLE_CX, RACK_H + 0.01, p.z]} s={[AISLE_W, 0.01, 1.2]} m={M.glass} deco />
          <Box p={[AISLE_X0, RACK_H / 2, p.z]} s={[0.02, RACK_H, 1.2]} m={M.glass} deco />
          <Box p={[AISLE_X1, RACK_H / 2, p.z]} s={[0.02, RACK_H, 1.2]} m={M.glass} deco />
        </group>
      ))}

      {/* building envelope (transparent for visibility) */}
      <Box p={[2.7, WALL_H / 2, -7.5]} s={[17.8, WALL_H, 0.1]} m={M.wall} deco />
      <Box p={[2.7, WALL_H / 2, 7.5]} s={[17.8, WALL_H, 0.1]} m={M.wall} deco />
      <Box p={[-6.2, WALL_H / 2, 0]} s={[0.1, WALL_H, 15]} m={M.wall} deco />
      {[-1, 1].map((sz) => (
        <group key={sz}>
          <Box p={[5.6, WALL_H / 2, sz * 4.2]} s={[0.1, WALL_H, 6.6]} m={M.wall} deco />
          <Box p={[11.6, WALL_H / 2, sz * 4.2]} s={[0.1, WALL_H, 6.6]} m={M.wall} deco />
        </group>
      ))}
      {/* yard fence */}
      <Box p={[16.3, 0.9, -7.5]} s={[9.4, 1.8, 0.03]} m={M.wall} deco />
      <Box p={[16.3, 0.9, 7.5]} s={[9.4, 1.8, 0.03]} m={M.wall} deco />
      <Box p={[21, 0.9, 0]} s={[0.03, 1.8, 15]} m={M.wall} deco />

      {/* ceiling: LED troffer lines over the aisles, white-painted support grid */}
      {[-6, -3, 0, 3, 6].map((z) => (
        <group key={z}>
          <Box p={[-0.3, 3.97, z]} s={[10.5, 0.04, 0.22]} m={M.paint} deco />
          <Box p={[-0.3, 3.945, z]} s={[10.3, 0.01, 0.16]} m={M.ceilingLight} deco />
        </group>
      ))}
      {[-4, 4].map((z) => (
        <Box key={z} p={[8.6, 3.95, z]} s={[5, 0.03, 0.12]} m={M.ceilingLight} deco />
      ))}

      <Label position={[0, 3.75, -3]} text="Pod 1" sub={podSub(1)} />
      <Label position={[0, 3.75, 3]} text="Pod 2" sub={podSub(2)} />
      <Label position={[-4.4, 0.25, -3]} text="Cold aisle" />
      <Label position={[-4.4, 0.25, 3]} text="Cold aisle" />
      <Label position={[-4.4, 0.25, 0]} text="Hot aisle" />
      <Label position={[8.6, 3.75, -4]} text="Electrical room" />
      <Label position={[8.6, 3.75, 4]} text="Mechanical room" />
      <Label position={[16.5, 3.4, 0]} text="Utility yard" />
    </group>
  )
}
