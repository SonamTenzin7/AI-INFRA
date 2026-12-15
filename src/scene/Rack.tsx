import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type * as THREE from 'three'
import { RACK_D, RACK_H, RACK_UNITS, RACK_W, U, U_BASE, itemCenterY, type RackDef } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { M } from './materials'
import { pwrLamp } from './PowerSync'
import { Pickable } from './Pickable'
import { Box, Pipe, damp } from './prims'
import { flowMat } from './flow'
import { rowKeyOf } from '../sim/cooling'
import type { Probe } from '../sim/probe'
import { RackItemView } from './RackItem'

const KIND_NAME = { b200: 'HGX B200', b300: 'HGX B300', mixed: 'Mixed B200 + B300 servers' }

function freeRanges(rack: RackDef): [number, number][] {
  const used = new Set<number>()
  rack.items.forEach((it) => {
    for (let u = it.u; u < it.u + it.height; u++) used.add(u)
  })
  const out: [number, number][] = []
  let start: number | null = null
  for (let u = 1; u <= RACK_UNITS + 1; u++) {
    const free = u <= RACK_UNITS && !used.has(u)
    if (free && start === null) start = u
    if (!free && start !== null) {
      out.push([start, u - 1])
      start = null
    }
  }
  return out
}

export function Rack({ rack }: { rack: RackDef }) {
  const selected = useAppStore((s) => s.selectedRackId === rack.id)
  const doorOpen = useAppStore((s) => s.selectedRackId === rack.id && s.doorOpen)
  const selectRack = useAppStore((s) => s.selectRack)
  const toggleDoor = useAppStore((s) => s.toggleDoor)
  const inspect = useAppStore((s) => s.inspect)
  const pulledId = useAppStore((s) => (s.selectedRackId === rack.id ? s.pulledItemId : null))
  const rk = rowKeyOf(rack)
  const pickProbe = (key: string, probe: Probe) => (selected ? inspect(key, `Rack ${rack.label}`, probe) : selectRack(rack.id))
  const hw = RACK_W / 2
  const hd = RACK_D / 2

  return (
    <group position={rack.position} rotation-y={rack.rotationY}>
      <Pickable
        label={`Rack ${rack.label} · ${KIND_NAME[rack.kind]}`}
        onPick={() => (selected ? inspect('rack', `Rack ${rack.label} · Pod ${rack.pod}`) : selectRack(rack.id))}
      >
        {/* frame */}
        {[-1, 1].map((sx) =>
          [-1, 1].map((sz) => <Box key={`${sx}${sz}`} p={[sx * (hw - 0.02), RACK_H / 2, sz * (hd - 0.02)]} s={[0.04, RACK_H, 0.04]} m={M.rackFrame} />),
        )}
        <Box p={[0, RACK_H - 0.015, 0]} s={[RACK_W, 0.03, RACK_D]} m={M.rackPanel} shadow />
        <Box p={[0, 0.04, 0]} s={[RACK_W, 0.08, RACK_D]} m={M.rackFrame} />
        <Box p={[-hw + 0.005, RACK_H / 2, 0]} s={[0.01, RACK_H - 0.04, RACK_D - 0.06]} m={M.rackPanel} shadow />
        <Box p={[hw - 0.005, RACK_H / 2, 0]} s={[0.01, RACK_H - 0.04, RACK_D - 0.06]} m={M.rackPanel} shadow />
        {/* blanking panels */}
        {freeRanges(rack).map(([a, b]) => {
          const h = (b - a + 1) * U
          return <Box key={a} p={[0, U_BASE + (a - 1) * U + h / 2, 0.55]} s={[0.46, h - 0.002, 0.015]} m={M.blank} />
        })}
        {/* ID plate */}
        <Box p={[0, RACK_H - 0.06, hd + 0.001]} s={[0.2, 0.04, 0.004]} m={rack.kind === 'b300' ? M.accentB300 : M.accentB200} deco />
      </Pickable>

      <Door open={doorOpen} onPick={() => (selected ? toggleDoor() : selectRack(rack.id))} />

      {rack.items.map((item) => (
        <RackItemView key={item.id} rack={rack} item={item} selected={selected} doorOpen={doorOpen} />
      ))}

      {/* rear: coolant manifolds (top-fed) + per-server QD hoses */}
      <Pickable label={`Rack ${rack.label} supply manifold`} onPick={() => pickProbe('rack-manifold', { kind: 'rack-sup', row: rk, rackId: rack.id })}>
        <Pipe a={[-0.17, RACK_H - 0.05, -0.53]} b={[-0.17, 0.15, -0.53]} radius={0.022} m={flowMat(`${rk}:drop-sup`)} />
      </Pickable>
      <Pickable label={`Rack ${rack.label} return manifold`} onPick={() => pickProbe('rack-manifold', { kind: 'rack-ret', row: rk, rackId: rack.id })}>
        <Pipe a={[0.17, 0.15, -0.53]} b={[0.17, RACK_H - 0.05, -0.53]} radius={0.022} m={flowMat(`${rk}:drop-ret`)} />
      </Pickable>
      {rack.items
        .filter((i) => i.type.startsWith('hgx') && i.id !== pulledId)
        .map((i) => {
          const y = itemCenterY(i)
          return (
            <group key={i.id}>
              <Pickable label={`U${i.u} supply hose (QD)`} onPick={() => pickProbe('server-qd', { kind: 'srv-sup', row: rk, rackId: rack.id, itemId: i.id })}>
                <Pipe a={[-0.17, y, -0.53]} b={[-0.03, y, -0.27]} radius={0.008} m={flowMat(`${rk}:hose-sup`)} />
              </Pickable>
              <Pickable label={`U${i.u} return hose (QD)`} onPick={() => pickProbe('server-qd', { kind: 'srv-ret', row: rk, rackId: rack.id, itemId: i.id })}>
                <Pipe a={[0.03, y, -0.27]} b={[0.17, y, -0.53]} radius={0.008} m={flowMat(`${rk}:hose-ret`)} />
              </Pickable>
            </group>
          )
        })}
      {([-1, 1] as const).map((sx) => {
        const S = sx < 0 ? 'A' : 'B'
        return (
          <Pickable key={sx} label={`Rack PDU ${S} (feed ${S})`} onPick={() => pickProbe('rack-pdu', { kind: 'pwr', equip: 'rack-pdu', side: S, row: rk, rackId: rack.id })}>
            <Box p={[sx * 0.262, 1.15, -0.5]} s={[0.05, 1.9, 0.06]} m={M.psu} />
            {Array.from({ length: 12 }, (_, k) => (
              <Box key={k} p={[sx * 0.262, 0.35 + k * 0.14, -0.468]} s={[0.03, 0.05, 0.004]} m={M.port} deco />
            ))}
            <Box p={[sx * 0.262, 2.02, -0.468]} s={[0.03, 0.02, 0.004]} m={M.screen} deco />
            <Box p={[sx * 0.262, 2.07, -0.467]} s={[0.012, 0.012, 0.004]} m={pwrLamp(`pdu:${rk}:${S}`)} deco />
            {/* whip up to the busway tap-off */}
            <Box p={[sx * 0.262, RACK_H + 0.02, -0.5]} s={[0.02, 0.06, 0.02]} m={M.port} deco />
          </Pickable>
        )
      })}

      
    </group>
  )
}

function Door({ open, onPick }: { open: boolean; onPick: () => void }) {
  const ref = useRef<THREE.Group>(null)
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y = damp(ref.current.rotation.y, open ? -1.85 : 0, 6, dt)
  })
  return (
    <group ref={ref} position={[-RACK_W / 2, 0, RACK_D / 2 + 0.012]}>
      <Pickable label={open ? 'Front door · click to close' : 'Front door · click to open'} onPick={onPick}>
        <Box p={[RACK_W / 2, RACK_H / 2, 0]} s={[RACK_W - 0.01, RACK_H - 0.08, 0.018]} m={M.rackDoor} />
        <Box p={[RACK_W - 0.04, 1.15, 0.02]} s={[0.02, 0.22, 0.02]} m={M.steel} />
      </Pickable>
    </group>
  )
}
