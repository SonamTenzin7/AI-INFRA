import { Html, OrbitControls } from '@react-three/drei'
import { Canvas, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { BW_BLOG, CHIP_ROWS, GPU_KB, GPU_PARTS } from '../data/gpuArch'
import { KB } from '../data/knowledge'
import { STATUS_LABEL } from '../data/hardware'
import { useAppStore } from '../store/useAppStore'
import { useLeftInset } from './layout'

type Gen = 'b200' | 'b300'

/**
 * Interactive GPU architecture model (spec §3C): an exploded, schematic Blackwell package.
 * Geometry is illustrative and not to scale; numbers shown come from NVIDIA (see gpuArch.ts).
 */
export function GpuExplorer() {
  const open = useAppStore((s) => s.gpuOpen)
  const setOpen = useAppStore((s) => s.openGpu)
  const pick = useAppStore((s) => s.gpuPick)
  const pickGpu = useAppStore((s) => s.pickGpu)
  const seen = useAppStore((s) => s.gpuSeen)
  const left = useLeftInset()
  const [gen, setGen] = useState<Gen>('b300')
  const [exploded, setExploded] = useState(true)
  const [plate, setPlate] = useState(true)
  const [sm, setSm] = useState(false)
  const [labels, setLabels] = useState(true)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, setOpen])
  // once opened, stay mounted (hidden, render loop paused): unmounting a Canvas that hosts drei <Html> labels races their cleanup
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  if (!mounted) return null
  const entry = pick ? (GPU_KB[pick] ?? KB[pick]) : undefined
  const found = GPU_PARTS.filter((p) => seen.includes(p)).length

  return (
    <div className="panel absolute top-17 bottom-3 z-30 flex flex-col p-3 text-xs" style={{ left, right: 404, display: open ? undefined : 'none' }}>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <h3 className="panel-h mr-2">GPU architecture · Blackwell package</h3>
        {(['b200', 'b300'] as Gen[]).map((g) => (
          <button key={g} className={`btn ${gen === g ? 'btn-on' : ''}`} onClick={() => setGen(g)}>
            {g.toUpperCase()}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-white/10" />
        <button className={`btn ${exploded ? 'btn-on' : ''}`} onClick={() => setExploded(!exploded)}>
          Exploded
        </button>
        <button className={`btn ${plate ? 'btn-on' : ''}`} onClick={() => setPlate(!plate)}>
          Cold plate
        </button>
        <button className={`btn ${sm ? 'btn-on' : ''}`} onClick={() => setSm(!sm)}>
          SM close-up
        </button>
        <button className={`btn ${labels ? 'btn-on' : ''}`} onClick={() => setLabels(!labels)}>
          Labels
        </button>
        <span className="ml-auto text-slate-400">
          Parts found {found}/{GPU_PARTS.length}
        </span>
        <button className="btn px-1.5" title="Close (Esc)" onClick={() => setOpen(false)}>
          ✕
        </button>
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        <div className="relative min-w-0 flex-1 overflow-hidden rounded border border-white/10 bg-[#0b0d10]">
          <Canvas frameloop={open ? 'always' : 'never'} camera={{ position: sm ? [0, 2.6, 2.2] : [1.9, 1.7, 2.2], fov: 40 }} dpr={[1, 2]} onPointerMissed={() => pickGpu(null)}>
            <color attach="background" args={['#0b0d10']} />
            <ambientLight intensity={0.6} />
            <directionalLight position={[3, 5, 2]} intensity={1.6} />
            <directionalLight position={[-3, 2, -2]} intensity={0.4} />
            {sm ? <SmCloseUp gen={gen} pick={pick} labels={labels} /> : <Package gen={gen} exploded={exploded} plate={plate} pick={pick} labels={labels} />}
            <OrbitControls makeDefault enableDamping target={[0, 0.15, 0]} />
          </Canvas>
          <p className="pointer-events-none absolute bottom-1.5 left-2 text-[10px] text-slate-500">Schematic, not to scale. Drag to rotate, scroll to zoom, click a part.</p>
        </div>
        <div className="flex w-80 shrink-0 flex-col gap-2 overflow-y-auto">
          {entry ? (
            <div className="rounded border border-white/10 bg-black/20 p-2 leading-snug">
              <h4 className="text-sm text-emerald-200">{entry.title}</h4>
              <Field n="1 · What it is" t={entry.what} />
              <Field n="2 · Why it matters" t={entry.why} />
              <Field n="3 · How it interacts" t={entry.interactions} />
              <div className="mt-1.5">
                <div className="panel-h">4 · Engineering considerations</div>
                <ul className="mt-0.5 list-disc pl-4 text-slate-300">
                  {entry.engineering.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="rounded border border-white/10 bg-black/20 p-2 text-slate-400">
              Click any part: die, SM, HBM stack, memory controller, NV-HBI bridge, NVLink ports, VRMs, substrate or cold plate. Turn on <b>SM close-up</b> to see CUDA cores and Tensor Cores.
            </p>
          )}
          <div className="rounded border border-white/10 bg-black/20 p-2">
            <div className="panel-h mb-1">B200 vs B300 · chip level</div>
            <table className="w-full text-[10.5px] leading-snug">
              <thead>
                <tr className="text-slate-500">
                  <th className="text-left font-normal" />
                  <th className={`text-left font-normal ${gen === 'b200' ? 'text-cyan-200' : ''}`}>B200</th>
                  <th className={`text-left font-normal ${gen === 'b300' ? 'text-cyan-200' : ''}`}>B300</th>
                </tr>
              </thead>
              <tbody>
                {CHIP_ROWS.map((r) => (
                  <tr key={r.label} className="border-t border-white/5 align-top" title={r.note}>
                    <td className="py-0.5 pr-1 text-slate-500">{r.label}</td>
                    <td className={`py-0.5 pr-1 ${r.b200.startsWith('not stated') ? 'text-slate-500 italic' : 'text-slate-200'}`}>{r.b200}</td>
                    <td className="py-0.5 text-slate-200">
                      {r.b300}
                      {r.note && <span className="text-amber-300"> *</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[10px] leading-snug text-slate-500">
              {STATUS_LABEL.datasheet}: {BW_BLOG}. The blog labels columns “Blackwell” and “Blackwell Ultra”. * Hover a row for its caveat.
            </p>
            <ul className="mt-1 list-disc pl-4 text-[10px] leading-snug text-slate-500">
              {CHIP_ROWS.filter((r) => r.note).map((r) => (
                <li key={r.label}>
                  <b className="text-slate-400">{r.label}:</b> {r.note}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}

function Field({ n, t }: { n: string; t: string }) {
  return (
    <div className="mt-1.5">
      <div className="panel-h">{n}</div>
      <p className="mt-0.5 text-slate-300">{t}</p>
    </div>
  )
}

/* ───────── 3D parts ───────── */

const COL: Record<string, string> = {
  'gpu-vrm': '#4b5563',
  'gpu-substrate': '#2f6b4f',
  'gpu-die': '#5b6b8c',
  'gpu-sm': '#7f9cc8',
  'mem-controller': '#c08a3e',
  'nv-hbi': '#e5c04a',
  'nvlink-port': '#a87fd6',
  hbm: '#8b95a5',
  'gpu-cold-plate': '#b87333',
  'tensor-core': '#00a888',
  'cuda-core': '#338ced',
}

function useMat(key: string, pick: string | null, opts: { opacity?: number } = {}) {
  const on = pick === key
  const m = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: COL[key] ?? '#888',
        roughness: 0.55,
        metalness: key === 'gpu-cold-plate' ? 0.7 : 0.15,
        transparent: opts.opacity !== undefined,
        opacity: opts.opacity ?? 1,
        emissive: on ? '#3a6df0' : '#000000',
        emissiveIntensity: on ? 0.6 : 0,
      }),
    [key, opts.opacity, on],
  )
  useEffect(() => () => m.dispose(), [m])
  return m
}

function Part({ k, children, pick }: { k: string; children: React.ReactNode; pick: string | null }) {
  const pickGpu = useAppStore((s) => s.pickGpu)
  const [hover, setHover] = useState(false)
  useEffect(() => {
    document.body.style.cursor = hover ? 'pointer' : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [hover])
  return (
    <group
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation()
        pickGpu(k)
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        setHover(true)
      }}
      onPointerOut={() => setHover(false)}
      userData={{ picked: pick === k }}
    >
      {children}
    </group>
  )
}

function Tag({ p, t, show }: { p: [number, number, number]; t: string; show: boolean }) {
  if (!show) return null
  return (
    <Html position={p} center zIndexRange={[40, 31]} style={{ pointerEvents: 'none' }}>
      <div className="rounded-sm border border-cyan-300/30 bg-slate-950/80 px-1.5 py-px text-[10px] whitespace-nowrap text-cyan-100">{t}</div>
    </Html>
  )
}

function Box({ p, s, m }: { p: [number, number, number]; s: [number, number, number]; m: THREE.Material }) {
  return (
    <mesh position={p} material={m}>
      <boxGeometry args={s} />
    </mesh>
  )
}

const DIE_X = 0.28
const DIE_W = 0.5
const DIE_D = 0.6

function Package({ gen, exploded, plate, pick, labels }: { gen: Gen; exploded: boolean; plate: boolean; pick: string | null; labels: boolean }) {
  const lift = exploded ? 0.14 : 0
  const yDie = 0.1 + lift
  const vrm = useMat('gpu-vrm', pick)
  const sub = useMat('gpu-substrate', pick)
  const die = useMat('gpu-die', pick)
  const mc = useMat('mem-controller', pick)
  const hbi = useMat('nv-hbi', pick)
  const nvl = useMat('nvlink-port', pick)
  const hbm = useMat('hbm', pick)
  const cold = useMat('gpu-cold-plate', pick, { opacity: exploded ? 1 : 0.35 })
  const carrier = useMemo(() => new THREE.MeshStandardMaterial({ color: '#1f3b2c', roughness: 0.8 }), [])
  const layers = gen === 'b300' ? 12 : 8
  const stacks: [number, number][] = [-1, 1].flatMap((side) => [-1, 1].flatMap((zs) => [0.13, 0.39].map((dx) => [side * dx, zs * 0.46] as [number, number])))
  return (
    <group>
      {/* SXM carrier + VRMs */}
      <Box p={[0, -0.03, 0]} s={[2.3, 0.04, 1.7]} m={carrier} />
      <Part k="gpu-vrm" pick={pick}>
        {[-1, 1].map((sx) =>
          Array.from({ length: 9 }, (_, i) => <Box key={`${sx}${i}`} p={[sx * 1.0, 0.03, -0.64 + i * 0.16]} s={[0.12, 0.08, 0.1]} m={vrm} />),
        )}
      </Part>
      <Tag p={[1.0, 0.18, -0.75]} t="Power delivery (VRMs)" show={labels} />
      {/* substrate */}
      <Part k="gpu-substrate" pick={pick}>
        <Box p={[0, 0.03, 0]} s={[1.5, 0.05, 1.25]} m={sub} />
      </Part>
      <Tag p={[-0.6, 0.08, 0.66]} t="Substrate / interposer" show={labels} />
      {/* dies */}
      {[-1, 1].map((sx) => (
        <group key={sx}>
          <Part k="gpu-die" pick={pick}>
            <Box p={[sx * DIE_X, yDie, 0]} s={[DIE_W, 0.03, DIE_D]} m={die} />
          </Part>
          <SmGrid x={sx * DIE_X} y={yDie + 0.017} pick={pick} dim={gen === 'b200'} />
          <Part k="mem-controller" pick={pick}>
            {[-1, 1].map((sz) => (
              <Box key={sz} p={[sx * DIE_X, yDie + 0.002, sz * (DIE_D / 2 - 0.025)]} s={[DIE_W - 0.04, 0.034, 0.04]} m={mc} />
            ))}
          </Part>
          <Part k="nvlink-port" pick={pick}>
            <Box p={[sx * (DIE_X + DIE_W / 2 - 0.02), yDie + 0.002, 0]} s={[0.035, 0.034, DIE_D - 0.12]} m={nvl} />
          </Part>
        </group>
      ))}
      <Part k="nv-hbi" pick={pick}>
        <Box p={[0, yDie, 0]} s={[0.06, 0.036, DIE_D - 0.16]} m={hbi} />
      </Part>
      <Tag p={[0, yDie + 0.12, 0]} t="NV-HBI 10 TB/s" show={labels} />
      <Tag p={[-DIE_X, yDie + 0.1, 0.12]} t={gen === 'b300' ? 'Die · 80 SMs' : 'Die (SM count not stated)'} show={labels} />
      <Tag p={[DIE_X + DIE_W / 2, yDie + 0.1, 0]} t="NVLink 1.8 TB/s" show={labels} />
      <Tag p={[DIE_X, yDie + 0.06, -DIE_D / 2 + 0.03]} t="Memory controllers" show={labels} />
      {/* HBM stacks */}
      <Part k="hbm" pick={pick}>
        {stacks.map(([x, z]) => (
          <group key={`${x}${z}`}>
            {Array.from({ length: layers }, (_, i) => (
              <Box key={i} p={[x, 0.07 + lift + i * (exploded ? 0.016 : 0.011), z]} s={[0.2, 0.009, 0.15]} m={hbm} />
            ))}
          </group>
        ))}
      </Part>
      <Tag p={[-0.39, 0.3 + lift, -0.46]} t={`HBM3e · ${gen === 'b300' ? '12-Hi, 288 GB max' : '192 GB max'}`} show={labels} />
      {/* cold plate */}
      {plate && (
        <Part k="gpu-cold-plate" pick={pick}>
          <Box p={[0, exploded ? 0.78 : 0.2, 0]} s={[1.45, 0.12, 1.2]} m={cold} />
          {[-0.35, 0.35].map((x) => (
            <mesh key={x} position={[x, (exploded ? 0.78 : 0.2) + 0.11, -0.45]} material={cold}>
              <cylinderGeometry args={[0.05, 0.05, 0.12, 16]} />
            </mesh>
          ))}
        </Part>
      )}
      {plate && <Tag p={[0, (exploded ? 0.78 : 0.2) + 0.25, -0.45]} t="Cold plate (coolant in / out)" show={labels} />}
    </group>
  )
}

/** 80 SM tiles per die (Blackwell Ultra: up to 160 SMs over two dies). */
function SmGrid({ x, y, pick, dim }: { x: number; y: number; pick: string | null; dim: boolean }) {
  const pickGpu = useAppStore((s) => s.pickGpu)
  const ref = useRef<THREE.InstancedMesh>(null)
  const mat = useMat('gpu-sm', pick, { opacity: dim ? 0.45 : 1 })
  const cols = 8
  const rows = 10
  useEffect(() => {
    const m = new THREE.Matrix4()
    let i = 0
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < rows; r++) {
        m.makeTranslation(x - 0.19 + c * 0.054, y, -0.235 + r * 0.052)
        ref.current?.setMatrixAt(i++, m)
      }
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true
  }, [x, y])
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, cols * rows]}
      material={mat}
      onClick={(e) => {
        e.stopPropagation()
        pickGpu('gpu-sm')
      }}
    >
      <boxGeometry args={[0.044, 0.008, 0.042]} />
    </instancedMesh>
  )
}

/** One SM, enlarged: four processing blocks, each with CUDA-core lanes and a Tensor Core. */
function SmCloseUp({ gen, pick, labels }: { gen: Gen; pick: string | null; labels: boolean }) {
  const base = useMat('gpu-sm', pick)
  const tc = useMat('tensor-core', pick)
  const cuda = useMat('cuda-core', pick)
  const shared = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3b4252', roughness: 0.7 }), [])
  return (
    <group>
      <Part k="gpu-sm" pick={pick}>
        <Box p={[0, -0.02, 0]} s={[1.8, 0.04, 1.8]} m={base} />
        <Box p={[0, 0.03, -0.78]} s={[1.7, 0.06, 0.16]} m={shared} />
      </Part>
      <Tag p={[0, 0.16, -0.78]} t={gen === 'b300' ? 'Shared memory / L1 · 256 KB TMEM' : 'Shared memory / L1 · TMEM'} show={labels} />
      {[0, 1, 2, 3].map((q) => {
        const qx = q % 2 ? 0.43 : -0.43
        const qz = q < 2 ? -0.2 : 0.48
        return (
          <group key={q}>
            <Part k="tensor-core" pick={pick}>
              <Box p={[qx, 0.07, qz + 0.12]} s={[0.6, 0.14, 0.24]} m={tc} />
            </Part>
            <Part k="cuda-core" pick={pick}>
              {Array.from({ length: 32 }, (_, i) => (
                <Box key={i} p={[qx - 0.27 + (i % 16) * 0.036, 0.03, qz - 0.13 + Math.floor(i / 16) * 0.06]} s={[0.026, 0.06, 0.04]} m={cuda} />
              ))}
            </Part>
          </group>
        )
      })}
      <Tag p={[-0.43, 0.25, -0.08]} t="Tensor Core (5th gen)" show={labels} />
      <Tag p={[0.43, 0.15, -0.36]} t={gen === 'b300' ? 'CUDA cores (32 per block, 128 per SM)' : 'CUDA cores (count not stated)'} show={labels} />
    </group>
  )
}
