import { RACK_BY_ID } from '../data/layout'
import type { Ctx } from './types'

/** Small read-only helpers for challenge tests. */
export const rowsOf = (c: Ctx) => c.snap.rows
export const row = (c: Ctx, k: string) => c.snap.rows.find((r) => r.key === k)
export const gpuMax = (c: Ctx) => Math.max(...c.snap.rows.flatMap((r) => r.groups.map((g) => g.caseC)))
export const allHeld = (c: Ctx, tol = 0.5) => c.snap.rows.every((r) => r.flowLpm > 1 && Math.abs(r.tS - c.cp.tcsSupplySetC) < tol)
export const noThrottle = (c: Ctx) => c.snap.rows.every((r) => r.groups.every((g) => g.throttle > 0.98 && !g.shutdown && !g.unpowered))
export const noCapped = (c: Ctx) => c.snap.rows.every((r) => r.groups.every((g) => !g.capped && !g.shutdown && !g.unpowered))
export const liveAlarms = (c: Ctx) => c.snap.alarms.active.filter((a) => a.clearedT === null)
export const noCritical = (c: Ctx) => !liveAlarms(c).some((a) => a.severity === 'critical')
export const itemType = (id: string | null) => {
  if (!id) return null
  const rack = RACK_BY_ID.get(id.replace(/-(S\d+|TOR|MGMT)$/, ''))
  return rack?.items.find((i) => i.id === id)?.type ?? null
}
export const rackOf = (id: string | null) => (id ? RACK_BY_ID.get(id) : undefined)
export const fx = (x: number, d = 1) => x.toFixed(d)
