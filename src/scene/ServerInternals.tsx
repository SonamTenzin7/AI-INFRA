import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { SYSTEMS } from '../data/hardware'
import type { RackDef, RackItem } from '../data/layout'
import { useAppStore } from '../store/useAppStore'
import { Label } from './Label'
import { M } from './materials'
import { Pickable } from './Pickable'
import { Box, Cyl, Hose } from './prims'

type V3 = [number, number, number]

/*
 * Schematic layout of a 4U liquid-cooled HGX server (front = +z).
 * Placement is educational; real OEM layouts differ (e.g. GPU tray below CPU tray).
 *
 *   z  0.40 ┌ front: NVMe bays
 *      0.29 │ fans
 *      0.25 │ HGX baseboard: 2 rows × 4 GPU SXM modules with cold plates
 *     -0.09 │ NVSwitch chips
 *     -0.135│ internal coolant manifold
 *     -0.245│ CPUs + cold plates, DDR5 DIMMs
 *     -0.37 │ compute NICs, PSUs at sides
 *     -0.40 └ rear: coolant quick-disconnects
 */
const GPU_X = [-0.165, -0.055, 0.055, 0.165]
const GPU_Z = [0.17, 0.0]
const CPU_X = [-0.085, 0.085]
const MAN_Z = -0.135

export function ServerInternals({ rack, item, h, open }: { rack: RackDef; item: RackItem; h: number; open: boolean }) {
  const inspect = useAppStore((s) => s.inspect)
  const sys = SYSTEMS[item.type as 'hgx-b200' | 'hgx-b300']
  const y0 = -h / 2 + 0.003
  const ctx = (part: string) => `${rack.label} · U${item.u} · ${sys.gpu} server · ${part}`
  const fans = useRef<THREE.Group>(null)

  useFrame((_, dt) => {
    fans.current?.children.forEach((c) => (c.rotation.z += dt * 18))
  })

  const plateTop = y0 + 0.003 + 0.006 + 0.02
  const supY = y0 + 0.062
  const retY = y0 + 0.08

  // hoses from every cold plate to the internal manifold
  const hoses = useMemo(() => {
    const out: { pts: V3[]; supply: boolean }[] = []
    const add = (x: number, z: number, top: number) => {
      ;[
        { dx: -0.012, y: supY, supply: true },
        { dx: 0.012, y: retY, supply: false },
      ].forEach(({ dx, y, supply }) => {
        const mx = THREE.MathUtils.clamp(x + dx, -0.155, 0.155)
        out.push({
          supply,
          pts: [
            [x + dx, top + 0.008, z],
            [x + dx, y + 0.01, z + (MAN_Z - z) * 0.25],
            [mx, y + 0.004, z + (MAN_Z - z) * 0.85],
            [mx, y, MAN_Z],
          ],
        })
      })
    }
    GPU_Z.forEach((z) => GPU_X.forEach((x) => add(x, z, plateTop)))
    CPU_X.forEach((x) => add(x, -0.245, y0 + 0.003 + 0.006 + 0.018))
    ;[-0.08, 0.08].forEach((x) => add(x, -0.093, y0 + 0.003 + 0.006 + 0.008))
    return out
  }, [plateTop, supY, retY, y0])

  return (
    <group>
      {/* ── HGX baseboard ── */}
      <Pickable label="HGX baseboard" onPick={() => inspect('hgx-baseboard', ctx('baseboard'))}>
        <Box p={[0, y0 + 0.0015, 0.0675]} s={[0.42, 0.003, 0.365]} m={M.pcb} />
      </Pickable>
      <Pickable label="Motherboard (CPU board)" onPick={() => inspect('cpu', ctx('CPU board'))}>
        <Box p={[0, y0 + 0.0015, -0.275]} s={[0.42, 0.003, 0.25]} m={M.pcbDark} />
      </Pickable>

      {/* ── GPU modules + cold plates ── */}
      {GPU_Z.map((z, row) =>
        GPU_X.map((x, col) => {
          const n = row * 4 + col
          return (
            <group key={n} position={[x, 0, z]}>
              <Pickable label={`GPU ${n} · ${sys.gpu} SXM module`} onPick={() => inspect('gpu-module', ctx(`GPU ${n}`))}>
                <Box p={[0, y0 + 0.003 + 0.003, 0]} s={[0.095, 0.006, 0.14]} m={M.substrate} />
                {/* VRM row */}
                {Array.from({ length: 6 }, (_, k) => (
                  <Box key={k} p={[-0.04 + k * 0.016, y0 + 0.011, -0.062]} s={[0.01, 0.004, 0.01]} m={M.chip} deco />
                ))}
              </Pickable>
              <Pickable label={`GPU ${n} · cold plate`} onPick={() => inspect('gpu-cold-plate', ctx(`GPU ${n} cold plate`))}>
                <Box p={[0, y0 + 0.009 + 0.01, 0.005]} s={[0.078, 0.02, 0.105]} m={M.coldPlate} shadow />
                <Box p={[0, plateTop + 0.0005, 0.005]} s={[0.05, 0.001, 0.07]} m={M.copper} deco />
                <Cyl p={[-0.012, plateTop + 0.004, 0]} s={[0.005, 0.008, 0.005]} m={M.supply} />
                <Cyl p={[0.012, plateTop + 0.004, 0]} s={[0.005, 0.008, 0.005]} m={M.ret} />
              </Pickable>
            </group>
          )
        }),
      )}

      {/* ── NVSwitch ── */}
      <Pickable label="NVLink Switch chips" onPick={() => inspect('nvswitch', ctx('NVSwitch'))}>
        {[-0.08, 0.08].map((x) => (
          <group key={x}>
            <Box p={[x, y0 + 0.006, -0.093]} s={[0.04, 0.006, 0.03]} m={M.chip} />
            <Box p={[x, y0 + 0.013, -0.093]} s={[0.032, 0.008, 0.024]} m={M.coldPlate} />
          </group>
        ))}
      </Pickable>

      {/* ── internal manifold + hoses ── */}
      <Pickable label="Internal coolant manifold & tubing" onPick={() => inspect('server-tubing', ctx('coolant tubing'))}>
        <Box p={[0, supY, MAN_Z]} s={[0.33, 0.012, 0.012]} m={M.supply} />
        <Box p={[0, retY, MAN_Z]} s={[0.33, 0.012, 0.012]} m={M.ret} />
        {hoses.map((hs, i) => (
          <Hose key={i} points={hs.pts} radius={0.0035} m={hs.supply ? M.supply : M.ret} />
        ))}
        <Hose points={[[-0.03, supY, MAN_Z], [-0.03, supY + 0.004, -0.3], [-0.03, y0 + 0.08, -0.395]]} radius={0.005} m={M.supply} />
        <Hose points={[[0.03, retY, MAN_Z], [0.03, retY, -0.3], [0.03, y0 + 0.08, -0.395]]} radius={0.005} m={M.ret} />
      </Pickable>

      {/* ── CPUs, cold plates, DIMMs ── */}
      {CPU_X.map((x, i) => (
        <group key={x}>
          <Pickable label={`CPU ${i}`} onPick={() => inspect('cpu', ctx(`CPU ${i}`))}>
            <Box p={[x, y0 + 0.006, -0.245]} s={[0.065, 0.006, 0.075]} m={M.chip} />
          </Pickable>
          <Pickable label={`CPU ${i} · cold plate`} onPick={() => inspect('cpu-cold-plate', ctx(`CPU ${i} cold plate`))}>
            <Box p={[x, y0 + 0.018, -0.245]} s={[0.055, 0.018, 0.062]} m={M.coldPlate} />
          </Pickable>
          <Pickable label={`DDR5 DIMMs (CPU ${i})`} onPick={() => inspect('dimm', ctx(`CPU ${i} DIMMs`))}>
            {[-1, 1].flatMap((side) =>
              Array.from({ length: 4 }, (_, j) => (
                <group key={`${side}${j}`}>
                  <Box p={[x + side * (0.042 + j * 0.007), y0 + 0.019, -0.245]} s={[0.0025, 0.032, 0.13]} m={M.dimm} />
                </group>
              )),
            )}
          </Pickable>
        </group>
      ))}

      {/* ── NICs ── */}
      <Pickable label={`Compute NICs ×8 (${sys.gpu === 'B300' ? 'ConnectX-8 800G' : 'ConnectX-7 400G'})`} onPick={() => inspect('nic', ctx('NICs'))}>
        {Array.from({ length: 8 }, (_, i) => (
          <group key={i}>
            <Box p={[-0.13 + i * 0.037, y0 + 0.02, -0.365]} s={[0.003, 0.034, 0.055]} m={M.pcb} />
            <Box p={[-0.13 + i * 0.037, y0 + 0.024, -0.395]} s={[0.022, 0.016, 0.012]} m={M.steel} />
          </group>
        ))}
      </Pickable>

      {/* ── PSUs ── */}
      <Pickable label={`Power supplies (${sys.psuCount} shown)`} onPick={() => inspect('psu', ctx('PSUs'))}>
        {[-1, 1].flatMap((sx) =>
          [0, 1, 2].map((k) => (
            <group key={`${sx}${k}`}>
              <Box p={[sx * 0.185, y0 + 0.025 + k * 0.045, -0.31]} s={[0.062, 0.04, 0.18]} m={M.psu} />
              <Box p={[sx * 0.185, y0 + 0.025 + k * 0.045, -0.401]} s={[0.04, 0.025, 0.003]} m={M.fan} deco />
            </group>
          )),
        )}
      </Pickable>

      {/* ── coolant QDs at rear ── */}
      <Pickable label="Coolant quick-disconnects (supply / return)" onPick={() => inspect('server-qd', ctx('QDs'))}>
        <Cyl p={[-0.03, y0 + 0.08, -0.415]} s={[0.011, 0.04, 0.011]} r={[Math.PI / 2, 0, 0]} m={M.supply} />
        <Cyl p={[0.03, y0 + 0.08, -0.415]} s={[0.011, 0.04, 0.011]} r={[Math.PI / 2, 0, 0]} m={M.ret} />
      </Pickable>

      {/* ── fans ── */}
      <Pickable label="Fans (residual air cooling)" onPick={() => inspect('fans', ctx('fans'))}>
        {Array.from({ length: 5 }, (_, i) => (
          <Box key={i} p={[-0.168 + i * 0.084, y0 + 0.045, 0.29]} s={[0.078, 0.085, 0.04]} m={M.fan} />
        ))}
        <group ref={fans}>
          {Array.from({ length: 5 }, (_, i) => (
            <mesh key={i} position={[-0.168 + i * 0.084, y0 + 0.045, 0.311]} raycast={() => null} material={M.steel}>
              <circleGeometry args={[0.032, 5]} />
            </mesh>
          ))}
        </group>
      </Pickable>

      {/* ── NVMe ── */}
      <Pickable label="NVMe SSDs (front bays)" onPick={() => inspect('nvme', ctx('NVMe'))}>
        {Array.from({ length: 8 }, (_, i) => (
          <Box key={i} p={[-0.16 + i * 0.045, y0 + 0.04, 0.36]} s={[0.034, 0.07, 0.065]} m={M.nvme} />
        ))}
      </Pickable>

      {open && (
        <>
          <Label position={[GPU_X[0], plateTop + 0.04, GPU_Z[0]]} text="GPU SXM + cold plate ×8" tone="part" />
          <Label position={[0, y0 + 0.04, -0.093]} text="NVSwitch" tone="part" />
          <Label position={[0, retY + 0.03, MAN_Z]} text="Internal manifold" tone="part" />
          <Label position={[CPU_X[1], y0 + 0.06, -0.245]} text="CPU + cold plate" tone="part" />
          <Label position={[0, y0 + 0.06, -0.37]} text="NICs" tone="part" />
          <Label position={[0.185, y0 + 0.15, -0.31]} text="PSUs" tone="part" />
          <Label position={[0, y0 + 0.1, 0.29]} text="Fans" tone="part" />
          <Label position={[0, y0 + 0.1, 0.36]} text="NVMe" tone="part" />
          <Label position={[0, y0 + 0.11, -0.43]} text="QDs" tone="part" />
        </>
      )}
    </group>
  )
}
