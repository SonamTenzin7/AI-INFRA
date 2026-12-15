import { OrbitControls, PointerLockControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitImpl, PointerLockControls as PLImpl } from 'three-stdlib'
import { BUILDING, HALL_SHOT, OBSTACLES } from '../data/layout'
import { useAppStore } from '../store/useAppStore'

const EYE = 1.65
const RADIUS = 0.25

function blocked(x: number, z: number) {
  if (x < BUILDING.minX + RADIUS || x > BUILDING.maxX - RADIUS || z < BUILDING.minZ + RADIUS || z > BUILDING.maxZ - RADIUS)
    return true
  return OBSTACLES.some((o) => x > o.minX - RADIUS && x < o.maxX + RADIUS && z > o.minZ - RADIUS && z < o.maxZ + RADIUS)
}

function useKeys() {
  const keys = useRef(new Set<string>())
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')
    }
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return
      keys.current.add(e.code)
      if (e.code === 'Backspace' || (e.code === 'Escape' && useAppStore.getState().cameraMode === 'orbit')) {
        useAppStore.getState().back()
      }
    }
    const up = (e: KeyboardEvent) => keys.current.delete(e.code)
    const clear = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [])
  return keys
}

const fwd = new THREE.Vector3()
const right = new THREE.Vector3()
const move = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

export function CameraRig() {
  const mode = useAppStore((s) => s.cameraMode)
  const locked = useAppStore((s) => s.walkLocked)
  const shot = useAppStore((s) => s.shot)
  const setWalkLocked = useAppStore((s) => s.setWalkLocked)
  const { camera, setEvents } = useThree()
  if (import.meta.env.DEV) (window as unknown as { __cam: THREE.Camera }).__cam = camera
  const orbit = useRef<OrbitImpl>(null)
  const pl = useRef<PLImpl>(null)
  const anim = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; via?: THREE.Vector3 } | null>(null)
  const keys = useKeys()

  // initial framing
  useEffect(() => {
    camera.position.set(...HALL_SHOT.pos)
    orbit.current?.target.set(...HALL_SHOT.target)
    orbit.current?.update()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // mode switches
  useEffect(() => {
    anim.current = null
    if (mode === 'orbit' && orbit.current) {
      camera.getWorldDirection(fwd)
      orbit.current.target.copy(camera.position).addScaledVector(fwd, 4)
      orbit.current.update()
    }
    if (mode === 'walk') {
      camera.position.y = EYE
      if (blocked(camera.position.x, camera.position.z)) {
        camera.position.set(-5.2, EYE, 0)
      }
      camera.up.set(0, 1, 0)
      camera.lookAt(camera.position.x + 3, EYE - 0.2, camera.position.z)
    }
  }, [mode, camera])

  // R3F pointer events are meaningless while the pointer is locked; WalkPicker takes over.
  useEffect(() => {
    setEvents({ enabled: !(mode === 'walk' && locked) })
  }, [mode, locked, setEvents])

  // lock via the overlay button (#walk-start)
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('#walk-start')) pl.current?.lock()
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  // camera flights
  useEffect(() => {
    if (!shot || mode !== 'orbit') return
    const pos = new THREE.Vector3(...shot.pos)
    // Long moves into the low aisle: go over the overhead services first, then descend.
    const far = camera.position.distanceTo(pos) > 3
    const via = far && pos.y < 3 ? new THREE.Vector3(pos.x, 3.6, pos.z) : undefined
    anim.current = { pos, target: new THREE.Vector3(...shot.target), via }
  }, [shot, mode, camera])

  useEffect(() => {
    const c = orbit.current
    if (!c) return
    const cancel = () => (anim.current = null)
    c.addEventListener('start', cancel)
    return () => c.removeEventListener('start', cancel)
  }, [mode])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const k = keys.current
    const fast = k.has('ShiftLeft') || k.has('ShiftRight')
    const speed = (mode === 'walk' ? (fast ? 4.5 : 2.2) : fast ? 10 : 4) * dt
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0)
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0)
    const v = mode === 'orbit' ? (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0) : 0

    camera.getWorldDirection(fwd)
    fwd.y = 0
    fwd.normalize()
    right.crossVectors(fwd, UP).normalize()
    move.set(0, 0, 0).addScaledVector(fwd, f * speed).addScaledVector(right, s * speed)
    move.y = v * speed

    if (mode === 'orbit' && orbit.current) {
      if (move.lengthSq() > 0) {
        anim.current = null
        camera.position.add(move)
        orbit.current.target.add(move)
      }
      if (anim.current) {
        const a = 1 - Math.exp(-4.5 * dt)
        const goal = anim.current.via ?? anim.current.pos
        camera.position.lerp(goal, anim.current.via ? 1 - Math.exp(-6 * dt) : a)
        orbit.current.target.lerp(anim.current.target, a)
        if (anim.current.via && camera.position.distanceTo(anim.current.via) < 0.4) anim.current.via = undefined
        else if (!anim.current.via && camera.position.distanceTo(anim.current.pos) < 0.005) anim.current = null
      }
      orbit.current.update()
    } else if (mode === 'walk') {
      const nx = camera.position.x + move.x
      const nz = camera.position.z + move.z
      if (!blocked(nx, camera.position.z)) camera.position.x = nx
      if (!blocked(camera.position.x, nz)) camera.position.z = nz
      camera.position.y = EYE
    }
  })

  return mode === 'orbit' ? (
    <OrbitControls
      ref={orbit}
      makeDefault
      enableDamping
      dampingFactor={0.09}
      minDistance={0.2}
      maxDistance={45}
      maxPolarAngle={Math.PI * 0.495}
      zoomSpeed={0.9}
    />
  ) : (
    <PointerLockControls ref={pl} makeDefault selector="#__no-auto-lock" onLock={() => setWalkLocked(true)} onUnlock={() => setWalkLocked(false)} />
  )
}
