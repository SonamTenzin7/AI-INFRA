import { SPEC_ROWS, STATUS_LABEL, type SpecStatus, type SpecValue } from '../data/hardware'

const BADGE: Record<SpecStatus, string> = {
  datasheet: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30',
  reported: 'bg-amber-400/15 text-amber-300 border-amber-400/30',
  assumption: 'bg-fuchsia-400/15 text-fuchsia-300 border-fuchsia-400/30',
}

export function StatusBadge({ status }: { status: SpecStatus }) {
  return <span className={`rounded border px-1 text-[9px] tracking-wide uppercase ${BADGE[status]}`}>{STATUS_LABEL[status]}</span>
}

function Cell({ v, on }: { v: SpecValue; on: boolean }) {
  return (
    <td className={`px-2 py-1.5 align-top ${on ? 'bg-white/[0.04]' : ''}`} title={v.source}>
      <div className="text-slate-200">{v.value}</div>
      <StatusBadge status={v.status} />
    </td>
  )
}

export function SpecCard({ highlight }: { highlight: 'b200' | 'b300' }) {
  return (
    <div>
      <h4 className="panel-h mb-1.5">B200 vs B300 · 8-GPU system reference</h4>
      <div className="overflow-hidden rounded border border-white/10">
        <table className="w-full text-[11px]">
          <thead className="bg-white/5 text-left text-slate-400">
            <tr>
              <th className="px-2 py-1 font-medium" />
              <th className={`px-2 py-1 font-medium ${highlight === 'b200' ? 'text-teal-300' : ''}`}>B200</th>
              <th className={`px-2 py-1 font-medium ${highlight === 'b300' ? 'text-amber-300' : ''}`}>B300</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {SPEC_ROWS.map((r) => (
              <tr key={r.label}>
                <td className="w-28 px-2 py-1.5 align-top text-slate-400">{r.label}</td>
                <Cell v={r.b200} on={highlight === 'b200'} />
                <Cell v={r.b300} on={highlight === 'b300'} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
        Hover a value for its source. DGX B200/B300 are NVIDIA's air-cooled 10U reference systems. The liquid-cooled servers in this hall are OEM HGX designs, whose power, PSU
        count and flow requirements come from the OEM datasheet. Always confirm against the current document revision.
      </p>
    </div>
  )
}
