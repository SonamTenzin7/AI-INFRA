import { useMemo } from 'react'
import * as THREE from 'three'
import { noRay } from './materials'

/** Shared unit geometries; meshes scale them. */
export const BOX = new THREE.BoxGeometry(1, 1, 1)
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 20)

type V3 = [number, number, number]

interface PrimProps {
  p?: V3
  s: V3
  m: THREE.Material
  r?: V3
  /** decorative = not raycastable */
  deco?: boolean
  shadow?: boolean
}

export function Box({ p = [0, 0, 0], s, m, r, deco, shadow }: PrimProps) {
  return (
    <mesh
      geometry={BOX}
      material={m}
      position={p}
      scale={s}
      rotation={r}
      castShadow={shadow}
      receiveShadow={shadow}
      {...(deco ? { raycast: noRay } : {})}
    />
  )
}

/** Cylinder: s = [radius, length, radius]; axis = Y unless rotated. */
export function Cyl({ p = [0, 0, 0], s, m, r, deco, shadow }: PrimProps) {
  return (
    <mesh
      geometry={CYL}
      material={m}
      position={p}
      scale={s}
      rotation={r}
      castShadow={shadow}
      {...(deco ? { raycast: noRay } : {})}
    />
  )
}

const Y = new THREE.Vector3(0, 1, 0)

/** Straight pipe between two points. */
export function Pipe({ a, b, radius, m, deco }: { a: V3; b: V3; radius: number; m: THREE.Material; deco?: boolean }) {
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a)
    const vb = new THREE.Vector3(...b)
    const dir = vb.clone().sub(va)
    const len = dir.length()
    const quat = new THREE.Quaternion().setFromUnitVectors(Y, dir.normalize())
    return { pos: va.add(vb).multiplyScalar(0.5), quat, len }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.join(), b.join()])
  return (
    <mesh
      geometry={CYL}
      material={m}
      position={pos}
      quaternion={quat}
      scale={[radius, len, radius]}
      {...(deco ? { raycast: noRay } : {})}
    />
  )
}

/** Smooth hose through control points. */
export function Hose({ points, radius, m }: { points: V3[]; radius: number; m: THREE.Material }) {
  const geo = useMemo(
    () => {
      const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)))
      const g = new THREE.TubeGeometry(curve, 24, radius, 8)
      // arc length + radius per vertex, used by the flow shader (see flow.ts)
      const len = curve.getLength()
      const uv = g.attributes.uv
      const aS = new Float32Array(uv.count)
      for (let i = 0; i < uv.count; i++) aS[i] = uv.getX(i) * len
      g.setAttribute('aS', new THREE.BufferAttribute(aS, 1))
      g.setAttribute('aR', new THREE.BufferAttribute(new Float32Array(uv.count).fill(radius), 1))
      return g
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points.flat().join()],
  )
  return <mesh geometry={geo} material={m} />
}

/** Frame-rate independent exponential approach. */
export function damp(current: number, target: number, lambda: number, dt: number) {
  return THREE.MathUtils.damp(current, target, lambda, dt)
}
