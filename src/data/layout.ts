import * as THREE from 'three'

/* ---------- physical constants (metres) ---------- */
export const RACK_W = 0.6
export const RACK_D = 1.2
export const RACK_H = 2.25
export const U = 0.04445 // 1 rack unit = 1.75 in
export const U_BASE = 0.1 // height of U1 bottom above floor
export const RACK_UNITS = 48

export const SERVER_W = 0.44
export const SERVER_D = 0.8
/** Server centre z in rack-local coords when racked (front of rack is +z). */
export const SERVER_Z_IN = 0.15
/** Server centre z when pulled out on rails. */
export const SERVER_Z_OUT = 0.88

export type ItemType = 'hgx-b200' | 'hgx-b300' | 'tor-switch' | 'mgmt-switch'

export interface RackItem {
  id: string
  type: ItemType
  /** bottom rack unit (1-based) */
  u: number
  height: number
}

export type RackKind = 'b200' | 'b300' | 'mixed'

export interface RackDef {
  id: string
  label: string
  pod: number
  row: 'A' | 'B'
  index: number
  position: [number, number, number]
  rotationY: number
  kind: RackKind
  items: RackItem[]
}

export interface PodDef {
  id: number
  z: number
  name: string
}

export const PODS: PodDef[] = [
  { id: 1, z: -3, name: 'Pod 1 · HGX B200' },
  { id: 2, z: 3, name: 'Pod 2 · HGX B300' },
]

export const RACKS_PER_ROW = 8
/** x of in-row CDU (row start) and network rack (row end) */
export const CDU_X = -(RACKS_PER_ROW / 2 + 0.5) * RACK_W
export const NET_X = (RACKS_PER_ROW / 2 + 0.5) * RACK_W

/** Rack contents as counts; servers fill from U3 upwards, B200 first (each server is homogeneous). */
export interface RackSpec {
  b200: number
  b300: number
}
export type RowKey = '1A' | '1B' | '2A' | '2B'
export const ROW_KEYS_ALL: RowKey[] = ['1A', '1B', '2A', '2B']
/** A hall layout: the racks in each of the four rows (1–8 racks, filled from the CDU end). */
export type HallSpec = Record<RowKey, RackSpec[]>

export const MAX_SERVERS_PER_RACK = 8

function itemsFor(spec: RackSpec, rackId: string): RackItem[] {
  const items: RackItem[] = []
  for (let i = 0; i < spec.b200 + spec.b300; i++)
    items.push({ id: `${rackId}-S${i + 1}`, type: i < spec.b200 ? 'hgx-b200' : 'hgx-b300', u: 3 + i * 4, height: 4 })
  items.push({ id: `${rackId}-TOR`, type: 'tor-switch', u: 45, height: 1 })
  items.push({ id: `${rackId}-MGMT`, type: 'mgmt-switch', u: 47, height: 1 })
  return items
}

function rowZ(podZ: number, row: 'A' | 'B') {
  return row === 'A' ? podZ - RACK_D : podZ + RACK_D
}

/** Racks of row A face +z (towards the pod's cold aisle); row B faces −z. */
export function rowRotation(row: 'A' | 'B') {
  return row === 'A' ? 0 : Math.PI
}

const kindOf = (s: RackSpec): RackKind => (s.b200 && s.b300 ? 'mixed' : s.b300 ? 'b300' : 'b200')

/** The hall as originally built: pod 1 B200, pod 2 B300, one mixed rack in each pod. */
export const REFERENCE_HALL: HallSpec = {
  '1A': Array.from({ length: 8 }, () => ({ b200: 8, b300: 0 })),
  '1B': Array.from({ length: 8 }, (_, i) => (i === 3 ? { b200: 4, b300: 4 } : { b200: 8, b300: 0 })),
  '2A': Array.from({ length: 8 }, (_, i) => (i === 4 ? { b200: 4, b300: 4 } : { b200: 0, b300: 8 })),
  '2B': Array.from({ length: 8 }, () => ({ b200: 0, b300: 8 })),
}

export function racksFromSpec(spec: HallSpec): RackDef[] {
  return PODS.flatMap((pod) =>
    (['A', 'B'] as const).flatMap((row) =>
      spec[`${pod.id}${row}` as RowKey].slice(0, RACKS_PER_ROW).map((rs, i) => {
        const id = `P${pod.id}-${row}${String(i + 1).padStart(2, '0')}`
        return {
          id,
          label: `${row}${String(i + 1).padStart(2, '0')}`,
          pod: pod.id,
          row,
          index: i,
          position: [(i - (RACKS_PER_ROW - 1) / 2) * RACK_W, 0, rowZ(pod.z, row)] as [number, number, number],
          rotationY: rowRotation(row),
          kind: kindOf(rs),
          items: itemsFor(rs, id),
        }
      }),
    ),
  )
}

/**
 * The live rack list. It is mutated in place by `setRacks` (design studio "Build in hall"),
 * so every importer sees the current hall. Caches derived from it check `layoutEpoch()`.
 */
export const RACKS: RackDef[] = racksFromSpec(REFERENCE_HALL)
export const RACK_BY_ID = new Map(RACKS.map((r) => [r.id, r]))
let epoch = 0
export const layoutEpoch = () => epoch

function podName(id: number) {
  const k = RACKS.filter((r) => r.pod === id)
  const b2 = k.some((r) => r.items.some((i) => i.type === 'hgx-b200'))
  const b3 = k.some((r) => r.items.some((i) => i.type === 'hgx-b300'))
  return `Pod ${id} · HGX ${b2 && b3 ? 'B200 + B300' : b3 ? 'B300' : 'B200'}`
}

export function setRacks(next: RackDef[]) {
  RACKS.splice(0, RACKS.length, ...next)
  RACK_BY_ID.clear()
  for (const r of RACKS) RACK_BY_ID.set(r.id, r)
  for (const p of PODS) p.name = podName(p.id)
  epoch++
}

/** Run `fn` with a different hall installed, then restore the live one (synchronous only). */
export function withLayout<T>(spec: HallSpec, fn: () => T): T {
  const saved = RACKS.slice()
  setRacks(racksFromSpec(spec))
  try {
    return fn()
  } finally {
    setRacks(saved)
  }
}

export function specOfRacks(racks: RackDef[] = RACKS): HallSpec {
  const out = { '1A': [], '1B': [], '2A': [], '2B': [] } as HallSpec
  for (const r of racks)
    out[`${r.pod}${r.row}` as RowKey].push({
      b200: r.items.filter((i) => i.type === 'hgx-b200').length,
      b300: r.items.filter((i) => i.type === 'hgx-b300').length,
    })
  return out
}

export interface RowEnd {
  id: string
  pod: number
  row: 'A' | 'B'
  position: [number, number, number]
  rotationY: number
}

export const ROW_ENDS: { cdus: RowEnd[]; netRacks: RowEnd[] } = {
  cdus: PODS.flatMap((p) =>
    (['A', 'B'] as const).map((row) => ({
      id: `CDU-P${p.id}${row}`,
      pod: p.id,
      row,
      position: [CDU_X, 0, rowZ(p.z, row)] as [number, number, number],
      rotationY: rowRotation(row),
    })),
  ),
  netRacks: PODS.flatMap((p) =>
    (['A', 'B'] as const).map((row) => ({
      id: `NET-P${p.id}${row}`,
      pod: p.id,
      row,
      position: [NET_X, 0, rowZ(p.z, row)] as [number, number, number],
      rotationY: rowRotation(row),
    })),
  ),
}

/** Axis-aligned obstacles for first-person collision (x/z extents). */
export interface Box2 {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

export const OBSTACLES: Box2[] = [
  ...PODS.flatMap((p) =>
    (['A', 'B'] as const).map((row) => {
      const z = rowZ(p.z, row)
      return { minX: CDU_X - RACK_W / 2, maxX: NET_X + RACK_W / 2, minZ: z - RACK_D / 2, maxZ: z + RACK_D / 2 }
    }),
  ),
  // partition walls (door gaps at |z| < 0.9)
  { minX: 5.5, maxX: 5.7, minZ: -7.5, maxZ: -0.9 },
  { minX: 5.5, maxX: 5.7, minZ: 0.9, maxZ: 7.5 },
  { minX: 11.5, maxX: 11.7, minZ: -7.5, maxZ: -0.9 },
  { minX: 11.5, maxX: 11.7, minZ: 0.9, maxZ: 7.5 },
  // electrical / mechanical equipment lineups (see Facility.tsx)
  { minX: 6.4, maxX: 7.4, minZ: -6.8, maxZ: -1.6 },
  { minX: 9.4, maxX: 10.6, minZ: -6.8, maxZ: -1.4 },
  { minX: 7.9, maxX: 8.9, minZ: -7.4, maxZ: -6.4 },
  { minX: 6.5, maxX: 9.6, minZ: 2.0, maxZ: 3.0 },
  { minX: 7.0, maxX: 10.9, minZ: 4.5, maxZ: 6.2 },
  // utility yard
  { minX: 13.0, maxX: 15.0, minZ: -6.4, maxZ: -1.6 },
  { minX: 15.5, maxX: 16.1, minZ: -5.8, maxZ: -2.2 },
  { minX: 16.6, maxX: 19.4, minZ: -6.4, maxZ: -1.6 },
  { minX: 13.2, maxX: 20.2, minZ: 2.0, maxZ: 6.6 },
]

/** Walkable site extents (building + utility yard). */
export const BUILDING = { minX: -6.2, maxX: 20.8, minZ: -7.4, maxZ: 7.4 }

/* ---------- transforms and camera framings ---------- */

const UP = new THREE.Vector3(0, 1, 0)

export function rackLocalToWorld(rack: { position: [number, number, number]; rotationY: number }, local: [number, number, number]) {
  return new THREE.Vector3(...local).applyAxisAngle(UP, rack.rotationY).add(new THREE.Vector3(...rack.position))
}

export function itemCenterY(item: RackItem) {
  return U_BASE + (item.u - 1) * U + (item.height * U) / 2
}

export interface CameraShot {
  pos: [number, number, number]
  target: [number, number, number]
}

export function shotForRack(rack: RackDef): CameraShot {
  return {
    // the cold aisle is only 1.2 m wide: frame diagonally from inside it
    pos: rackLocalToWorld(rack, [1.7, 1.45, 1.3]).toArray() as [number, number, number],
    target: rackLocalToWorld(rack, [0, 1.15, 0.6]).toArray() as [number, number, number],
  }
}

export function shotForItem(rack: RackDef, item: RackItem, open: boolean): CameraShot {
  const y = itemCenterY(item)
  const z = SERVER_Z_OUT
  return open
    ? {
        pos: rackLocalToWorld(rack, [0.16, y + 0.72, 1.55]).toArray() as [number, number, number],
        target: rackLocalToWorld(rack, [0, y, z - 0.02]).toArray() as [number, number, number],
      }
    : {
        pos: rackLocalToWorld(rack, [0.75, y + 0.45, 1.65]).toArray() as [number, number, number],
        target: rackLocalToWorld(rack, [0, y, z]).toArray() as [number, number, number],
      }
}

export const HALL_SHOT: CameraShot = { pos: [-9, 9.5, 12], target: [2.5, 0.6, 0] }

export function shotForCdu(end: RowEnd, open: boolean): CameraShot {
  return open
    ? {
        // near-frontal from across the 1.2 m aisle: a diagonal view would be blocked by the cabinet side panels
        pos: rackLocalToWorld(end, [0.3, 1.5, 1.72]).toArray() as [number, number, number],
        target: rackLocalToWorld(end, [0, 1.15, -0.05]).toArray() as [number, number, number],
      }
    : {
        pos: rackLocalToWorld(end, [1.7, 1.45, 1.3]).toArray() as [number, number, number],
        target: rackLocalToWorld(end, [0, 1.15, 0.6]).toArray() as [number, number, number],
      }
}
