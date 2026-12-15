import { Environment, Lightformer, PerformanceMonitor } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { useState } from 'react'
import { HALL_SHOT, RACKS } from '../data/layout'
import { CameraRig } from './CameraRig'
import { Facility } from './Facility'
import { Hall } from './Hall'
import { Overhead } from './Overhead'
import { Rack } from './Rack'
import { WalkPicker } from './WalkPicker'

export function Scene() {
  const [dpr, setDpr] = useState(1.5)
  return (
    <Canvas
      shadows
      dpr={dpr}
      camera={{ position: HALL_SHOT.pos, fov: 50, near: 0.03, far: 200 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <PerformanceMonitor onIncline={() => setDpr(1.75)} onDecline={() => setDpr(1)} />
      <color attach="background" args={['#0a0c0f']} />
      <fog attach="fog" args={['#0a0c0f', 28, 70]} />

      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#cfe3ff', '#1a1c20', 0.6]} />
      <directionalLight
        castShadow
        position={[10, 18, 9]}
        intensity={1.5}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-14}
        shadow-camera-right={22}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-camera-far={60}
        shadow-bias={-0.0004}
      />
      <pointLight position={[-0.3, 3.6, -3]} intensity={6} distance={9} color="#e8f1ff" />
      <pointLight position={[-0.3, 3.6, 3]} intensity={6} distance={9} color="#e8f1ff" />

      {/* local reflection environment — no network download */}
      <Environment resolution={128} frames={1}>
        <Lightformer intensity={2.2} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[20, 6, 1]} />
        <Lightformer intensity={0.8} position={[-10, 3, 0]} rotation-y={Math.PI / 2} scale={[20, 3, 1]} color="#9fc7ff" />
        <Lightformer intensity={0.6} position={[10, 3, 0]} rotation-y={-Math.PI / 2} scale={[20, 3, 1]} color="#ffd9b0" />
      </Environment>

      <Hall />
      <Facility />
      <Overhead />
      {RACKS.map((r) => (
        <Rack key={r.id} rack={r} />
      ))}

      <CameraRig />
      <WalkPicker />
    </Canvas>
  )
}
