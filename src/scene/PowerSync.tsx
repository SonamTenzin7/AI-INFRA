import { useEffect } from 'react'
import * as THREE from 'three'
import { useSim } from '../sim/engine'
import { ROW_KEYS, SIDES } from '../sim/power'
import { useAppStore } from '../store/useAppStore'

/* Shared, live-updated materials for the electrical scene (one per lamp / busway). */
export const LAMP = { ok: '#3cff8a', warn: '#ffb347', crit: '#ff3b30', off: '#1d2126' } as const
const lamps = new Map<string, THREE.MeshBasicMaterial>()
const buses = new Map<string, THREE.MeshStandardMaterial>()

/** keys: util:A tx:A lv:A gen:A ups:A bat:A rpp:A pdu:1A:A psu:1A:A */
export function pwrLamp(key: string) {
  let m = lamps.get(key)
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: LAMP.ok, toneMapped: false })
    lamps.set(key, m)
  }
  return m
}

/** Busway material for row/side: emissive glow ∝ loading, red when tripped. */
export function busMat(key: string) {
  let m = buses.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: '#7c5cd6', roughness: 0.45, metalness: 0.3, emissive: '#b9a6ff', emissiveIntensity: 0.1 })
    buses.set(key, m)
  }
  return m
}

const set = (k: string, c: keyof typeof LAMP) => pwrLamp(k).color.set(LAMP[c])

/** Pushes the live electrical state into the scene materials. */
export function PowerSync() {
  const pw = useSim((s) => s.snap.power)
  const rating = useAppStore((s) => s.elec.buswayRatingA)
  useEffect(() => {
    pw.sides.forEach((s) => {
      const S = s.side
      set(`util:${S}`, s.utilityOk ? 'ok' : 'crit')
      set(`tx:${S}`, s.source === 'utility' ? 'ok' : 'off')
      set(`lv:${S}`, s.source === 'utility' ? 'ok' : s.source === 'gen' ? 'warn' : 'crit')
      set(`gen:${S}`, s.gen === 'running' ? 'warn' : s.gen === 'starting' ? 'warn' : s.gen === 'failed' ? 'crit' : 'off')
      set(`ups:${S}`, s.ups === 'off' ? 'crit' : s.ups === 'battery' || s.ups === 'bypass' ? 'warn' : 'ok')
      set(`bat:${S}`, s.battKw > 1 ? (s.soc < 0.2 ? 'crit' : 'warn') : s.soc <= 0 ? 'crit' : 'ok')
      set(`rpp:${S}`, s.upsLive ? 'ok' : 'crit')
    })
    for (const row of ROW_KEYS)
      for (const S of SIDES) {
        const b = pw.buses.find((x) => x.key === `${row}:${S}`)!
        const m = busMat(`${row}:${S}`)
        if (b.tripped) {
          m.emissive.set('#ff2a1a')
          m.emissiveIntensity = 0.9
        } else {
          const f = b.live ? Math.min(1.3, b.amps / rating) : 0
          m.emissive.set(f > 1 ? '#ff3b1f' : '#b9a6ff')
          m.emissiveIntensity = b.live ? 0.06 + 0.5 * f * f : 0
        }
        set(`pdu:${row}:${S}`, b.tripped ? 'crit' : b.live ? 'ok' : 'off')
        set(`psu:${row}:${S}`, b.live ? 'ok' : 'crit')
      }
  }, [pw, rating])
  return null
}

/** Generator running? (read inside useFrame without re-rendering) */
export function genRunning(side: 'A' | 'B') {
  const s = useSim.getState().snap.power.sides[side === 'A' ? 0 : 1]
  return s.gen === 'running' || s.gen === 'starting'
}
