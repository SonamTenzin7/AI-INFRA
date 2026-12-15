import { Html } from '@react-three/drei'
import { useAppStore } from '../store/useAppStore'

interface Props {
  position: [number, number, number]
  text: string
  sub?: string
  tone?: 'zone' | 'part'
  force?: boolean
  /** only shown in the hall overview */
  hall?: boolean
  /** keep mounted but hidden */
  hidden?: boolean
}

export function Label({ position, text, sub, tone = 'zone', force, hall, hidden }: Props) {
  // zone labels only in the hall overview; part labels always (when labels are on)
  const show = useAppStore((s) => !hidden && (force || (s.showLabels && ((tone === 'part' && !hall) || (s.selectedRackId === null && s.selectedCduId === null)))))
  // Keep Html mounted and toggle visibility: unmounting drei <Html> roots mid-render warns under React 19.
  return (
    <Html position={position} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none', display: show ? 'block' : 'none' }}>
      <div
        className={
          tone === 'zone'
            ? 'whitespace-nowrap rounded-sm border border-white/15 bg-black/60 px-2 py-0.5 text-[11px] font-medium tracking-wide text-slate-200 uppercase backdrop-blur-sm'
            : 'whitespace-nowrap rounded-sm border border-cyan-300/30 bg-slate-950/75 px-1.5 py-px text-[10px] text-cyan-100'
        }
      >
        {text}
        {sub && <span className="ml-1 text-slate-400 normal-case">{sub}</span>}
      </div>
    </Html>
  )
}
