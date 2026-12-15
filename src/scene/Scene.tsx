import { Environment, Lightformer, PerformanceMonitor } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { useState } from 'react'
import { HALL_SHOT, RACKS } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { CameraRig } from './CameraRig'
import { Facility } from './Facility'
import { FlowSync } from './FlowSync'
import { PowerSync } from './PowerSync'
import { AlarmBeacons } from './AlarmBeacons'
import { FaultMarkers } from './FaultMarkers'
import { Hall } from './Hall'
import { Overhead } from './Overhead'
import { Rack } from './Rack'
import { SelectionMarker } from './SelectionMarker'
import { WalkPicker } from './WalkPicker'

export function Scene() {
  const [dpr, setDpr] = useState(1.5)
  const hallVersion = useAppStore((s) => s.hallVersion)
  return (
    <Canvas
      shadows
      dpr={dpr}
      camera={{ position: HALL_SHOT.pos, fov: 50, near: 0.03, far: 200 }}
      gl={{ antialias: true, powerPreference: 'high-performance', toneMappingExposure: 1.0 }}
    >
      <PerformanceMonitor onIncline={() => setDpr(1.75)} onDecline={() => setDpr(1)} />
      {/* evenly lit hall under LED troffers; light surroundings, dark floor, so equipment reads clearly */}
      <color attach="background" args={['#c9ced4']} />
      <fog attach="fog" args={['#c9ced4', 34, 85]} />

      <ambientLight intensity={0.3} />
      <hemisphereLight args={['#ffffff', '#4a5057', 0.75]} />
      <directionalLight
        castShadow
        position={[8, 20, 10]}
        intensity={1.25}
        color="#fffaf2"
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-14}
        shadow-camera-right={22}
        shadow-camera-top={12}
        shadow-camera-bottom={-12}
        shadow-camera-far={60}
        shadow-bias={-0.0004}
        shadow-radius={4}
      />
      {/* aisle lighting under the cold-aisle containment roofs */}
      {[-3, 3].flatMap((z) =>
        [-2.4, 0, 2.4].map((x) => <pointLight key={`${x}${z}`} position={[x, 2.1, z]} intensity={1.4} distance={4.5} decay={1.6} color="#f4f8ff" />),
      )}

      {/* local reflection environment — a ceiling of LED panels, no network download */}
      <Environment resolution={128} frames={1}>
        <color attach="background" args={['#4a5057']} />
        {[-6, -3, 0, 3, 6].map((z) => (
          <Lightformer key={z} intensity={1.6} position={[0, 6, z]} rotation-x={Math.PI / 2} scale={[18, 0.6, 1]} />
        ))}
        <Lightformer intensity={0.9} position={[-12, 3, 0]} rotation-y={Math.PI / 2} scale={[20, 4, 1]} color="#eef4ff" />
        <Lightformer intensity={0.7} position={[12, 3, 0]} rotation-y={-Math.PI / 2} scale={[20, 4, 1]} color="#fff4e6" />
      </Environment>

      <FlowSync />
      <PowerSync />
      <AlarmBeacons />
      <FaultMarkers />
      <Hall />
      <Facility />
      <Overhead />
      {/* re-rendered (not remounted) when a design is built: hallVersion changes the rack list */}
      {RACKS.map((r) => (
        <Rack key={`${r.id}:${hallVersion}`} rack={r} />
      ))}
      <SelectionMarker />

      <CameraRig />
      <WalkPicker />
    </Canvas>
  )
}
