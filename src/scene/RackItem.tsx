import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type * as THREE from 'three'
import { NETWORK_ITEMS, SYSTEMS } from '../data/hardware'
import { SERVER_D, SERVER_W, SERVER_Z_IN, SERVER_Z_OUT, U, itemCenterY, type RackDef, type RackItem } from '../data/layout'
import { isServer } from '../sim/rack'
import { useAppStore } from '../store/useAppStore'
import { Label } from './Label'
import { M } from './materials'
import { Pickable } from './Pickable'
import { Box, damp } from './prims'
import { ServerInternals } from './ServerInternals'
import { statusLed } from './flow'
import { rowKeyOf } from '../sim/cooling'

interface Props {
  rack: RackDef
  item: RackItem
  selected: boolean
  doorOpen: boolean
}

export function RackItemView({ rack, item, selected, doorOpen }: Props) {
  const pulled = useAppStore((s) => s.pulledItemId === item.id)
  const chassisOpen = useAppStore((s) => s.pulledItemId === item.id && s.chassisOpen)
  const selectRack = useAppStore((s) => s.selectRack)
  const toggleDoor = useAppStore((s) => s.toggleDoor)
  const pullItem = useAppStore((s) => s.pullItem)
  const inspect = useAppStore((s) => s.inspect)
  const setChassisOpen = useAppStore((s) => s.setChassisOpen)

  const ref = useRef<THREE.Group>(null)
  const lid = useRef<THREE.Group>(null)
  const server = isServer(item.type)
  const h = item.height * U - 0.003
  const depth = server ? SERVER_D : 0.6
  const zIn = server ? SERVER_Z_IN : 0.27

  useFrame((_, dt) => {
    if (ref.current) ref.current.position.z = damp(ref.current.position.z, pulled ? SERVER_Z_OUT : zIn, 5, dt)
    if (lid.current) {
      const o = chassisOpen ? 1 : 0
      lid.current.position.y = damp(lid.current.position.y, h / 2 + o * 0.32, 6, dt)
      lid.current.position.z = damp(lid.current.position.z, -o * 0.35, 6, dt)
      lid.current.visible = lid.current.position.y < h / 2 + 0.28
    }
  })

  const name = server ? SYSTEMS[item.type as 'hgx-b200' | 'hgx-b300'].name : NETWORK_ITEMS[item.type as 'tor-switch' | 'mgmt-switch'].name
  const ctx = `${rack.label} · U${item.u}`

  const onPick = () => {
    if (!selected) return selectRack(rack.id)
    if (!doorOpen) return toggleDoor()
    if (!server) return inspect(item.type, ctx)
    if (pulled) return inspect(item.type, ctx)
    pullItem(item.id)
  }

  const label = !selected
    ? `Rack ${rack.label}`
    : !doorOpen
      ? 'Front door · click to open'
      : server && !pulled
        ? `${name} · U${item.u} · click to slide out`
        : `${name} · U${item.u}`

  const accent = item.type === 'hgx-b300' ? M.accentB300 : M.accentB200
  const fz = depth / 2

  return (
    <group ref={ref} position={[0, itemCenterY(item), zIn]}>
      <Pickable label={label} onPick={onPick}>
        {server && pulled ? (
          <>
            {/* open-top chassis tub */}
            <Box p={[0, -h / 2 + 0.0015, 0]} s={[SERVER_W, 0.003, depth]} m={M.chassis} shadow />
            <Box p={[-SERVER_W / 2 + 0.0015, 0, 0]} s={[0.003, h, depth]} m={M.chassis} />
            <Box p={[SERVER_W / 2 - 0.0015, 0, 0]} s={[0.003, h, depth]} m={M.chassis} />
            <Box p={[0, 0, -fz + 0.0015]} s={[SERVER_W, h, 0.003]} m={M.chassisDark} />
            {/* telescopic rails back into the rack */}
            <Box p={[-SERVER_W / 2 - 0.006, 0, -0.55]} s={[0.008, 0.03, 0.8]} m={M.steel} deco />
            <Box p={[SERVER_W / 2 + 0.006, 0, -0.55]} s={[0.008, 0.03, 0.8]} m={M.steel} deco />
          </>
        ) : (
          <Box p={[0, 0, 0]} s={[SERVER_W, h, depth]} m={M.chassisDark} />
        )}
        {/* front bezel */}
        <Box p={[0, 0, fz]} s={[SERVER_W + 0.02, h, 0.012]} m={M.bezel} />
        <Box p={[-SERVER_W / 2 + 0.004, 0, fz + 0.007]} s={[0.006, h * 0.8, 0.003]} m={server ? accent : M.ledBlue} deco />
        <Box p={[SERVER_W / 2 - 0.01, h / 2 - 0.012, fz + 0.007]} s={[0.01, 0.008, 0.003]} m={server ? statusLed(rowKeyOf(rack), item.type) : M.ledGreen} deco />
        {selected &&
          (server ? (
            <>
              {Array.from({ length: 8 }, (_, i) => (
                <Box key={i} p={[-0.16 + i * 0.045, -0.01, fz + 0.007]} s={[0.036, h * 0.62, 0.003]} m={M.nvme} deco />
              ))}
              {Array.from({ length: 8 }, (_, i) => (
                <Box key={`l${i}`} p={[-0.16 + i * 0.045, h * 0.38, fz + 0.008]} s={[0.004, 0.004, 0.003]} m={M.ledGreen} deco />
              ))}
              <Box p={[-SERVER_W / 2 - 0.004, 0, fz + 0.015]} s={[0.012, h * 0.7, 0.02]} m={M.steel} deco />
              <Box p={[SERVER_W / 2 + 0.004, 0, fz + 0.015]} s={[0.012, h * 0.7, 0.02]} m={M.steel} deco />
            </>
          ) : (
            Array.from({ length: 16 }, (_, i) => (
              <Box key={i} p={[-0.17 + i * 0.022, 0, fz + 0.007]} s={[0.016, h * 0.55, 0.003]} m={M.port} deco />
            ))
          ))}
      </Pickable>

      {server && pulled && (
        <>
          <group ref={lid} position={[0, h / 2, 0]}>
            <Pickable label="Top cover · click to remove" onPick={() => setChassisOpen(true)}>
              <Box p={[0, 0.0015, 0]} s={[SERVER_W, 0.003, depth - 0.02]} m={M.chassis} />
            </Pickable>
          </group>
          {!chassisOpen && <Label position={[0, h / 2 + 0.06, 0]} text={name} sub="click the top cover to open" tone="part" force />}
          {chassisOpen && <ServerInternals rack={rack} item={item} h={h} open />}
        </>
      )}
    </group>
  )
}
