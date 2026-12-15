import * as THREE from 'three'

/**
 * Procedural textures for the hall (no downloads). One canvas each, repeated across the floor.
 * Scale: one texture tile = one 600 × 600 mm raised-floor tile.
 */
function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat: [number, number]) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  draw(c.getContext('2d')!, size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(...repeat)
  t.anisotropy = 8
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Solid raised-floor tile: high-pressure laminate with a dark edge trim. */
function solidTile(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#3a4047'
  g.fillRect(0, 0, s, s)
  // faint laminate speckle
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(200,210,220,${Math.random() * 0.04})`
    g.fillRect(Math.random() * s, Math.random() * s, 1.5, 1.5)
  }
  g.strokeStyle = '#1c1f23'
  g.lineWidth = 3
  g.strokeRect(1.5, 1.5, s - 3, s - 3)
  g.strokeStyle = 'rgba(255,255,255,0.08)'
  g.lineWidth = 1
  g.strokeRect(4, 4, s - 8, s - 8)
}

/** Perforated (25 % open) supply tile for the cold aisles. */
function perfTile(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#4b525a'
  g.fillRect(0, 0, s, s)
  g.fillStyle = '#0f1113'
  const n = 14
  const pad = s * 0.08
  const step = (s - 2 * pad) / n
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      g.beginPath()
      g.arc(pad + (i + 0.5) * step, pad + (j + 0.5) * step, step * 0.28, 0, Math.PI * 2)
      g.fill()
    }
  g.strokeStyle = '#131518'
  g.lineWidth = 3
  g.strokeRect(1.5, 1.5, s - 3, s - 3)
}

/** Sealed concrete / epoxy for plant rooms. */
function epoxy(g: CanvasRenderingContext2D, s: number) {
  g.fillStyle = '#474d54'
  g.fillRect(0, 0, s, s)
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = `rgba(210,215,220,${Math.random() * 0.05})`
    g.fillRect(Math.random() * s, Math.random() * s, 2, 2)
  }
}

let cache: { floor: THREE.CanvasTexture; perf: THREE.CanvasTexture; epoxy: THREE.CanvasTexture } | null = null
export function hallTextures(itFloor: [number, number], aisle: [number, number]) {
  cache ??= {
    floor: canvasTex(256, solidTile, [itFloor[0] / 0.6, itFloor[1] / 0.6]),
    perf: canvasTex(256, perfTile, [aisle[0] / 0.6, aisle[1] / 0.6]),
    epoxy: canvasTex(256, epoxy, [6, 6]),
  }
  return cache
}
