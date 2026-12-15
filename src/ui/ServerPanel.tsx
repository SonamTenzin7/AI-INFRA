import { SYSTEMS } from '../data/hardware'
import type { RackDef, RackItem } from '../data/layout'
import { useAppStore } from '../store/useAppStore'

const PARTS: [string, string][] = [
  ['gpu-module', 'GPU SXM modules ×8'],
  ['gpu-cold-plate', 'GPU cold plates'],
  ['nvswitch', 'NVLink Switch chips'],
  ['hgx-baseboard', 'HGX baseboard'],
  ['cpu', 'Host CPUs ×2'],
  ['cpu-cold-plate', 'CPU cold plates'],
  ['dimm', 'DDR5 DIMMs'],
  ['nvme', 'NVMe SSDs'],
  ['nic', 'Compute NICs ×8'],
  ['psu', 'Power supplies'],
  ['fans', 'Fans'],
  ['server-tubing', 'Internal coolant tubing'],
  ['server-qd', 'Quick-disconnects'],
]

export function ServerPanel({ rack, item }: { rack: RackDef; item: RackItem }) {
  const open = useAppStore((s) => s.chassisOpen)
  const setOpen = useAppStore((s) => s.setChassisOpen)
  const pullItem = useAppStore((s) => s.pullItem)
  const inspect = useAppStore((s) => s.inspect)
  const key = useAppStore((s) => s.inspectKey)
  const sys = SYSTEMS[item.type as 'hgx-b200' | 'hgx-b300']
  const ctx = `${rack.label} · U${item.u} · ${sys.gpu} server`

  return (
    <div className="panel p-4 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="panel-h">Server · Rack {rack.label} · U{item.u}</h3>
          <p className="mt-0.5 text-sm" style={{ color: sys.accent }}>
            {sys.name}
          </p>
        </div>
        <div className="flex gap-1.5">
          <button className={`btn ${open ? 'btn-on' : ''}`} onClick={() => setOpen(!open)}>
            {open ? 'Close chassis' : 'Open chassis'}
          </button>
          <button className="btn" onClick={() => pullItem(null)}>
            Push back
          </button>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Stat label="GPUs" value={`${sys.gpus} × ${sys.gpu}`} />
        <Stat label="Budget power" value={sys.maxPowerKw.value} />
        <Stat label="Form factor" value={`${sys.rackUnits}U`} />
      </div>
      <h4 className="panel-h mt-3 mb-1">Components {open ? '· click in 3D or below' : '· open the chassis to explore'}</h4>
      <div className="flex flex-wrap gap-1">
        {PARTS.map(([k, l]) => (
          <button key={k} disabled={!open} className={`btn px-1.5 py-0.5 text-[11px] ${key === k ? 'btn-on' : ''}`} onClick={() => inspect(k, ctx)}>
            {l}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[10px] text-slate-500">The internal layout is schematic. Real OEM 4U DLC systems often stack the GPU tray and CPU tray on two levels.</p>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-white/10 bg-black/20 px-2 py-1">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="num text-[12px] text-slate-100">{value}</div>
    </div>
  )
}
