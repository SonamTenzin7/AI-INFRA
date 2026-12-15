import * as THREE from 'three'

/**
 * Coolant flow visualisation.
 *  - Colour  = coolant temperature (tempColor).
 *  - Chevrons move along the pipe at a speed proportional to the computed mean
 *    velocity (V̇ / A), so faster flow really looks faster. Chevrons point downstream.
 * One material per "stream" key (e.g. "1A:hdr-sup"); geometry decides direction (a → b).
 */

export const VISUAL_SPEED = 0.3 // animation m/s per real m/s

const time = { value: 0 }
export const flowClock = time

const vertex = /* glsl */ `
  uniform float uTime;
  varying float vS;
  varying float vR;
  varying vec3 vN;
  varying vec3 vView;
  #ifdef TUBE
  attribute float aS;
  attribute float aR;
  #endif
  void main() {
    #ifdef TUBE
      vS = aS;
      vR = aR;
    #else
      vS = (position.y + 0.5) * length(modelMatrix[1].xyz);
      vR = length(modelMatrix[0].xyz);
    #endif
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vView = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uSpeed;
  uniform float uFlowing;
  varying float vS;
  varying float vR;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    vec3 n = normalize(vN);
    float facing = abs(dot(n, vView));
    float spacing = max(vR * 7.0, 0.035);
    // silhouette lags behind the centre line → chevron tip points downstream
    float s = vS + facing * vR * 2.2;
    float ph = fract((s - uTime * uSpeed) / spacing);
    float stripe = smoothstep(0.0, 0.1, ph) * (1.0 - smoothstep(0.3, 0.45, ph));
    float light = 0.6 + 0.4 * max(dot(n, normalize(vec3(0.3, 1.0, 0.4))), 0.0);
    // dark rim gives every pipe a crisp outline against both the light hall and the dark floor
    float rim = smoothstep(0.0, 0.45, facing);
    vec3 base = uColor * light * mix(0.45, 1.0, rim);
    // moving bands: lighter tint of the same hue, so flow reads without washing the colour out
    vec3 col = mix(base, mix(uColor, vec3(1.0), 0.35), stripe * mix(0.2, 0.6, uFlowing));
    col += vec3(1.0) * pow(max(dot(reflect(-vView, n), normalize(vec3(0.3, 1.0, 0.4))), 0.0), 24.0) * 0.25;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`

interface StreamState {
  tempC: number
  velocity: number
}

const mats = new Map<string, THREE.ShaderMaterial>()
const state = new Map<string, StreamState>()

function apply(m: THREE.ShaderMaterial, s: StreamState) {
  ;(m.uniforms.uColor.value as THREE.Color).copy(tempColor(s.tempC))
  m.uniforms.uSpeed.value = s.velocity * VISUAL_SPEED
  m.uniforms.uFlowing.value = s.velocity > 1e-4 ? 1 : 0
}

export function flowMat(key: string, tube = false): THREE.ShaderMaterial {
  const id = tube ? `${key}|tube` : key
  let m = mats.get(id)
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: {
        uTime: time,
        uSpeed: { value: 0 },
        uFlowing: { value: 0 },
        uColor: { value: new THREE.Color('#3f9bff') },
      },
      vertexShader: vertex,
      fragmentShader: fragment,
      defines: tube ? { TUBE: '' } : {},
    })
    mats.set(id, m)
    const s = state.get(key)
    if (s) apply(m, s)
  }
  return m
}

/** Update a stream's temperature (°C) and mean velocity (m/s). */
export function setStream(key: string, tempC: number, velocity: number) {
  const s = { tempC, velocity }
  state.set(key, s)
  const a = mats.get(key)
  const b = mats.get(`${key}|tube`)
  if (a) apply(a, s)
  if (b) apply(b, s)
}

/* ───────── temperature colour scale ───────── */

export const TEMP_STOPS: [number, string][] = [
  [20, '#1f5fd1'],
  [28, '#2b8cff'],
  [33, '#7fb0ec'],
  [37, '#ff9a3d'],
  [42, '#ff6a1f'],
  [50, '#d62d20'],
]

const stopColors = TEMP_STOPS.map(([t, c]) => [t, new THREE.Color(c)] as const)
const tmp = new THREE.Color()

/** NaN (no steady state, e.g. no flow) renders as hot. */
export function tempColor(tC: number): THREE.Color {
  if (!Number.isFinite(tC)) return tmp.copy(stopColors[stopColors.length - 1][1])
  if (tC <= stopColors[0][0]) return tmp.copy(stopColors[0][1])
  for (let i = 1; i < stopColors.length; i++) {
    const [t1, c1] = stopColors[i]
    const [t0, c0] = stopColors[i - 1]
    if (tC <= t1) return tmp.copy(c0).lerp(c1, (tC - t0) / (t1 - t0))
  }
  return tmp.copy(stopColors[stopColors.length - 1][1])
}

export const TEMP_GRADIENT_CSS = `linear-gradient(90deg, ${TEMP_STOPS.map(([t, c]) => `${c} ${((t - 20) / 30) * 100}%`).join(', ')})`

/* ───────── server status LEDs (one material per row × server type) ───────── */
const leds = new Map<string, THREE.MeshBasicMaterial>()
export const LED_COLORS = { ok: '#3cff8a', throttle: '#ffb347', shutdown: '#ff3b30' }
export function statusLed(rowKey: string, type: string) {
  const k = `${rowKey}|${type}`
  let m = leds.get(k)
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: LED_COLORS.ok })
    leds.set(k, m)
  }
  return m
}
