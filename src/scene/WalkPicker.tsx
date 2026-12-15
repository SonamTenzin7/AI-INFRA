import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useAppStore } from '../store/useAppStore'

const CENTER = new THREE.Vector2(0, 0)

/** First-person picking: raycast from the crosshair (screen centre) while the pointer is locked. */
export function WalkPicker() {
  const active = useAppStore((s) => s.cameraMode === 'walk' && s.walkLocked)
  const setHover = useAppStore((s) => s.setHover)
  const { camera, scene } = useThree()
  const ray = useMemo(() => {
    const r = new THREE.Raycaster()
    r.far = 6
    return r
  }, [])
  const acc = useRef(0)

  const find = useMemo(
    () => () => {
      ray.setFromCamera(CENTER, camera)
      const hit = ray.intersectObjects(scene.children, true)[0]
      let o: THREE.Object3D | null = hit?.object ?? null
      while (o) {
        if (o.userData.pick) return o.userData as { pick: () => void; pickLabel: string }
        o = o.parent
      }
      return null
    },
    [camera, scene, ray],
  )

  useEffect(() => {
    if (!active) return
    const onDown = (e: MouseEvent) => {
      if (e.button === 0) find()?.pick()
    }
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('mousedown', onDown)
      setHover(null)
    }
  }, [active, find, setHover])

  useFrame((_, dt) => {
    if (!active) return
    acc.current += dt
    if (acc.current < 0.1) return
    acc.current = 0
    setHover(find()?.pickLabel ?? null)
  })
  return null
}
