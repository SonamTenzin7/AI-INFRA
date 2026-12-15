import type { ThreeEvent } from '@react-three/fiber'
import type { ReactNode } from 'react'
import { useAppStore } from '../store/useAppStore'

interface Props {
  label: string
  onPick: () => void
  disabled?: boolean
  children: ReactNode
}

/**
 * Click/hover wrapper. Stores the handler in userData so the first-person
 * WalkPicker can trigger the same action from a centre-screen raycast.
 */
export function Pickable({ label, onPick, disabled, children }: Props) {
  const setHover = useAppStore((s) => s.setHover)
  return (
    <group
      userData={disabled ? {} : { pick: onPick, pickLabel: label }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        if (disabled) return
        e.stopPropagation()
        if (e.delta > 4) return // was a drag, not a click
        onPick()
      }}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        if (disabled) return
        e.stopPropagation()
        setHover(label)
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        if (disabled) return
        setHover(null)
        document.body.style.cursor = 'auto'
      }}
    >
      {children}
    </group>
  )
}
