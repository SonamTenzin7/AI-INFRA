import { useEffect, useMemo, useState } from 'react'
import {
  MODULES,
  advanceSteps,
  assignmentCorrect,
  exercisesOpen,
  moduleComplete,
  moduleStatus,
  moduleUnlocked,
  quizPassed,
} from '../learn/curriculum'
import { liveCtx, runActs } from '../learn/run'
import { PASS_MARK, type Calc, type Module } from '../learn/types'
import { useSim } from '../sim/engine'
import { useAppStore } from '../store/useAppStore'

/**
 * Stage 8 curriculum. Gating applies to the exercises only: the knowledge check opens the
 * challenge and assignment, and a complete module opens the next. The 3D hall, the dashboard,
 * the fault lab and every control stay free at all times.
 */
export function Learn() {
  const id = useAppStore((s) => s.learnModule)
  const m = MODULES.find((x) => x.id === id)
  return m ? <ModuleView key={m.id} m={m} /> : <CourseMap />
}

const MODEL_NOTE =
  'Simplified educational models: formulas and simulator values teach the physics and the trade-offs. They are not OEM-certified engineering calculations. Use manufacturer documentation and qualified design tools for real projects.'

function CourseMap() {
  const p = useAppStore((s) => s.learn)
  const open = useAppStore((s) => s.openModule)
  const reset = useAppStore((s) => s.resetLearn)
  const openGpu = useAppStore((s) => s.openGpu)
  const done = MODULES.filter((m) => moduleComplete(p, m)).length
  return (
    <div className="flex flex-col gap-3">
      <section className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between">
          <h3 className="panel-h">Course · AI data-centre engineering</h3>
          <span className="num text-slate-400">
            {done}/{MODULES.length} complete
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded bg-white/5">
          <div className="h-full bg-cyan-400/70" style={{ width: `${(done / MODULES.length) * 100}%` }} />
        </div>
        <p className="text-slate-500">
          Each module: lesson → 3D demonstrations → calculators → knowledge check (≥ {PASS_MARK * 100} % opens the exercises) → live challenge → assignment.
          Completing a module opens the next. The 3D hall and every panel stay free to explore at any time.
        </p>
      </section>
      <ol className="flex flex-col gap-1">
        {MODULES.map((m) => {
          const st = moduleStatus(p, m)
          return (
            <li key={m.id}>
              <button
                disabled={st === 'locked'}
                onClick={() => open(m.id)}
                title={st === 'locked' ? `Complete module ${m.n - 1} first` : undefined}
                className={`flex w-full items-start gap-2 rounded border px-2 py-1.5 text-left transition ${
                  st === 'done'
                    ? 'border-emerald-400/30 bg-emerald-400/5 hover:bg-emerald-400/10'
                    : st === 'open'
                      ? 'border-cyan-400/30 bg-cyan-400/5 hover:bg-cyan-400/10'
                      : 'cursor-not-allowed border-white/5 opacity-50'
                }`}
              >
                <span className={`num mt-px w-5 shrink-0 text-right ${st === 'done' ? 'text-emerald-300' : st === 'open' ? 'text-cyan-300' : 'text-slate-500'}`}>
                  {st === 'done' ? '✓' : st === 'locked' ? '🔒' : m.n}
                </span>
                <span className="flex-1">
                  <span className="block text-slate-200">{m.title}</span>
                  <span className="block text-[10px] text-slate-500">
                    {m.n}. · ~{m.minutes} min{p.quiz[m.id] !== undefined && ` · quiz ${Math.round(p.quiz[m.id] * 100)} %`}
                    {p.challenge[m.id] && ' · challenge ✓'}
                    {p.assignment[m.id] && ' · assignment ✓'}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <div className="flex flex-wrap gap-1.5">
        <button className="btn" onClick={() => openGpu(true)}>
          Open GPU architecture explorer
        </button>
        <button
          className="btn btn-danger"
          onClick={() => {
            if (confirm('Reset all course progress, quiz scores and notes?')) reset()
          }}
        >
          Reset progress
        </button>
      </div>
      <p className="text-[10px] text-slate-500">{MODEL_NOTE}</p>
    </div>
  )
}

type Sec = 'learn' | 'demos' | 'calc' | 'quiz' | 'challenge' | 'assignment'
const SECS: [Sec, string][] = [
  ['learn', 'Learn'],
  ['demos', '3D demos'],
  ['calc', 'Calculate'],
  ['quiz', 'Check'],
  ['challenge', 'Challenge'],
  ['assignment', 'Assignment'],
]

function ModuleView({ m }: { m: Module }) {
  const p = useAppStore((s) => s.learn)
  const open = useAppStore((s) => s.openModule)
  const [sec, setSec] = useState<Sec>('learn')
  const unlocked = moduleUnlocked(p, m)
  const exOpen = exercisesOpen(p, m)
  const next = MODULES[MODULES.indexOf(m) + 1]
  const tick = (s: Sec) =>
    s === 'quiz' ? quizPassed(p, m) : s === 'challenge' ? !!p.challenge[m.id] : s === 'assignment' ? !!p.assignment[m.id] : false

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button className="btn" onClick={() => open(null)}>
          ← Course
        </button>
        <span className="num text-slate-500">Module {m.n}/12</span>
        {moduleComplete(p, m) && <span className="ml-auto text-emerald-300">✓ complete</span>}
      </div>
      <h2 className="text-sm font-semibold text-slate-100">{m.title}</h2>
      {!unlocked && (
        <p className="rounded border border-amber-400/30 bg-amber-400/5 p-2 text-amber-100">
          This module is locked until module {m.n - 1} is complete. You can still read it and use the 3D hall freely.
        </p>
      )}
      <div className="flex flex-wrap gap-1">
        {SECS.map(([s, l]) => {
          const locked = (s === 'challenge' || s === 'assignment') && !exOpen
          return (
            <button key={s} className={`btn px-2 ${sec === s ? 'btn-on' : ''}`} onClick={() => setSec(s)}>
              {locked ? '🔒 ' : ''}
              {l}
              {tick(s) ? ' ✓' : ''}
            </button>
          )
        })}
      </div>

      {sec === 'learn' && <LessonView m={m} />}
      {sec === 'demos' && <DemosView m={m} />}
      {sec === 'calc' && m.calcs.map((c) => <CalcView key={c.title} c={c} />)}
      {sec === 'quiz' && <QuizView m={m} locked={!unlocked} />}
      {(sec === 'challenge' || sec === 'assignment') && !exOpen ? (
        <p className="rounded border border-white/10 bg-white/5 p-2 text-slate-300">
          🔒 Score at least {PASS_MARK * 100} % on this module’s knowledge check{!unlocked && ` (after completing module ${m.n - 1})`} to open the challenge and the assignment.
          The fundamentals first: the 3D hall stays free meanwhile.
        </p>
      ) : sec === 'challenge' ? (
        <ChallengeView m={m} />
      ) : sec === 'assignment' ? (
        <AssignmentView m={m} />
      ) : null}

      {moduleComplete(p, m) && next && (
        <button className="btn btn-on self-start" onClick={() => open(next.id)}>
          Next: {next.n}. {next.title} →
        </button>
      )}
    </div>
  )
}

function LessonView({ m }: { m: Module }) {
  return (
    <div className="flex flex-col gap-3 leading-relaxed">
      <section>
        <h3 className="panel-h mb-1">Objectives</h3>
        <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
          {m.objectives.map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>
      </section>
      {m.lesson.map((s) => (
        <section key={s.h}>
          <h3 className="mb-1 font-semibold text-cyan-100">{s.h}</h3>
          {s.p.map((t) => (
            <p key={t} className="mb-1.5 text-slate-300">
              {t}
            </p>
          ))}
        </section>
      ))}
      <section className="flex flex-col gap-1.5">
        <h3 className="panel-h">Real-world examples</h3>
        {m.examples.map((e) => (
          <div key={e.title} className="rounded border border-white/10 bg-white/[0.03] p-2">
            <div className="font-semibold text-slate-200">{e.title}</div>
            <p className="text-slate-400">{e.text}</p>
          </div>
        ))}
      </section>
    </div>
  )
}

function DemosView({ m }: { m: Module }) {
  const [ran, setRan] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-slate-500">Each demonstration drives the real 3D scene and simulation. “Baseline” steps first clear faults and restore default operating conditions.</p>
      {m.demos.map((d) => (
        <div key={d.title} className={`rounded border p-2 ${ran === d.title ? 'border-cyan-400/40 bg-cyan-400/5' : 'border-white/10 bg-white/[0.03]'}`}>
          <div className="mb-1 flex items-center gap-2">
            <span className="flex-1 font-semibold text-slate-200">{d.title}</span>
            <button
              className="btn btn-on"
              onClick={() => {
                runActs(d.acts)
                setRan(d.title)
              }}
            >
              ▶ Run in 3D
            </button>
          </div>
          <p className="mb-1 text-slate-400">{d.text}</p>
          <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
            {d.observe.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
      ))}
      <button className="btn self-start" onClick={() => runActs([{ do: 'baseline' }, { do: 'speed', x: 1 }])}>
        Reset simulation to baseline
      </button>
    </div>
  )
}

function CalcView({ c }: { c: Calc }) {
  const [v, setV] = useState<Record<string, number>>(() => Object.fromEntries(c.inputs.map((i) => [i.id, i.value])))
  const r = useMemo(() => c.compute(v), [c, v])
  return (
    <div className="flex flex-col gap-1.5 rounded border border-white/10 bg-white/[0.03] p-2">
      <div className="flex items-baseline gap-2">
        <span className="flex-1 font-semibold text-slate-200">{c.title}</span>
        <span className="rounded bg-amber-400/10 px-1 text-[9px] tracking-wide text-amber-200 uppercase">educational model</span>
      </div>
      <code className="num text-cyan-200">{c.formula}</code>
      {c.inputs.map((i) => (
        <label key={i.id} className="flex items-center gap-2">
          <span className="w-36 shrink-0 text-slate-400">{i.label}</span>
          <input
            type="range"
            min={i.min}
            max={i.max}
            step={i.step}
            value={v[i.id]}
            onChange={(e) => setV({ ...v, [i.id]: +e.target.value })}
            className="min-w-0 flex-1 accent-cyan-400"
          />
          <input
            type="number"
            min={i.min}
            max={i.max}
            step={i.step}
            value={v[i.id]}
            onChange={(e) => {
              const x = +e.target.value
              if (Number.isFinite(x)) setV({ ...v, [i.id]: x })
            }}
            className="num w-20 rounded border border-white/10 bg-black/30 px-1 text-right"
          />
          <span className="w-12 text-slate-500">{i.unit}</span>
        </label>
      ))}
      <div className="mt-1 rounded bg-black/30 p-1.5">
        <div className="num text-base text-cyan-100">
          {Number.isFinite(r.value) ? r.value.toLocaleString(undefined, { maximumFractionDigits: r.digits, minimumFractionDigits: r.digits }) : '—'} {r.unit}
        </div>
        <div className="num text-[10px] text-slate-400">{r.working}</div>
      </div>
      {c.note && <p className="text-[10px] text-slate-500">{c.note}</p>}
    </div>
  )
}

function QuizView({ m, locked }: { m: Module; locked: boolean }) {
  const setLearn = useAppStore((s) => s.setLearn)
  const best = useAppStore((s) => s.learn.quiz[m.id])
  const [ans, setAns] = useState<(number | null)[]>(() => m.quiz.map(() => null))
  const [submitted, setSubmitted] = useState(false)
  const score = ans.filter((a, i) => a === m.quiz[i].answer).length / m.quiz.length
  return (
    <div className="flex flex-col gap-2">
      <p className="text-slate-500">
        Pass mark {PASS_MARK * 100} %. {best !== undefined && `Best so far: ${Math.round(best * 100)} %.`}
      </p>
      {m.quiz.map((q, qi) => (
        <div key={q.q} className="rounded border border-white/10 bg-white/[0.03] p-2">
          <div className="mb-1 text-slate-200">
            {qi + 1}. {q.q}
          </div>
          <div className="flex flex-col gap-0.5">
            {q.options.map((o, oi) => {
              const chosen = ans[qi] === oi
              const tone = submitted ? (oi === q.answer && chosen ? 'border-emerald-400/50 bg-emerald-400/10' : chosen ? 'border-red-400/50 bg-red-400/10' : 'border-transparent') : chosen ? 'border-cyan-400/50 bg-cyan-400/10' : 'border-transparent hover:bg-white/5'
              return (
                <button
                  key={o}
                  disabled={submitted}
                  className={`rounded border px-1.5 py-0.5 text-left text-slate-300 ${tone}`}
                  onClick={() => setAns(ans.map((a, i) => (i === qi ? oi : a)))}
                >
                  {String.fromCharCode(65 + oi)}. {o}
                </button>
              )
            })}
          </div>
          {submitted && <p className={`mt-1 ${ans[qi] === q.answer ? 'text-emerald-300' : 'text-amber-200'}`}>{ans[qi] === q.answer ? '✓ ' : '✗ '}{q.why}</p>}
        </div>
      ))}
      {!submitted ? (
        <button
          className="btn btn-on self-start"
          disabled={ans.some((a) => a === null) || locked}
          title={locked ? 'Complete the previous module first' : undefined}
          onClick={() => {
            setSubmitted(true)
            setLearn((p) => ({ ...p, quiz: { ...p.quiz, [m.id]: Math.max(p.quiz[m.id] ?? 0, score) } }))
          }}
        >
          Submit answers
        </button>
      ) : (
        <div className="flex items-center gap-2">
          <span className={score >= PASS_MARK ? 'text-emerald-300' : 'text-amber-200'}>
            Score {Math.round(score * 100)} % — {score >= PASS_MARK ? 'passed: the challenge and the assignment are open.' : 'review the lesson and try again.'}
          </span>
          <button
            className="btn ml-auto"
            onClick={() => {
              setAns(m.quiz.map(() => null))
              setSubmitted(false)
            }}
          >
            Retry
          </button>
        </div>
      )}
      {locked && <p className="text-amber-200">Knowledge checks for this module open once module {m.n - 1} is complete.</p>}
    </div>
  )
}

function ChallengeView({ m }: { m: Module }) {
  const ch = m.challenge
  const solved = useAppStore((s) => !!s.learn.challenge[m.id])
  const setLearn = useAppStore((s) => s.setLearn)
  const [done, setDone] = useState(0)
  const [active, setActive] = useState(!ch.setup)
  const [hint, setHint] = useState(false)
  const finished = done >= ch.steps.length

  useEffect(() => {
    if (!active || finished) return
    const t = setInterval(() => setDone((d) => advanceSteps(m, d, liveCtx())), 400)
    return () => clearInterval(t)
  }, [active, finished, m])

  useEffect(() => {
    if (finished && !solved) setLearn((p) => ({ ...p, challenge: { ...p.challenge, [m.id]: true } }))
  }, [finished, solved, setLearn, m.id])

  const start = () => {
    if (ch.setup) runActs(ch.setup)
    setDone(0)
    setActive(true)
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="rounded border border-cyan-400/20 bg-cyan-400/5 p-2">
        <div className="mb-1 font-semibold text-cyan-100">{ch.title}</div>
        <p className="text-slate-300">{ch.brief}</p>
      </div>
      <div className="flex gap-1.5">
        <button className="btn btn-on" onClick={start}>
          {ch.setup ? (active ? '↺ Restart scenario' : '▶ Start scenario') : '↺ Restart checks'}
        </button>
        <button className={`btn ${hint ? 'btn-on' : ''}`} onClick={() => setHint(!hint)}>
          Hint
        </button>
        {solved && <span className="ml-auto self-center text-emerald-300">✓ completed before</span>}
      </div>
      <SpeedRow />
      {ch.setup && !active && <p className="text-slate-500">Starting the scenario resets the simulation to baseline and applies the challenge conditions.</p>}
      {hint && <p className="rounded bg-white/5 p-2 text-amber-100">{ch.hint}</p>}
      <ol className="flex flex-col gap-1">
        {ch.steps.map((s, i) => (
          <li key={s.label} className={`flex gap-2 ${i < done ? 'text-emerald-300' : i === done && active ? 'text-slate-100' : 'text-slate-500'}`}>
            <span className="num w-4">{i < done ? '✓' : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
      <p className="text-[10px] text-slate-500">Checked live against the simulation every 0.4 s; steps latch in order. Use any panel, the dashboard or the fault lab.</p>
      {finished && (
        <div className="rounded border border-emerald-400/30 bg-emerald-400/5 p-2">
          <div className="font-semibold text-emerald-200">Challenge complete</div>
          <p className="text-slate-300">{ch.debrief}</p>
        </div>
      )}
    </div>
  )
}

/** Simulation clock controls, so long scenarios can be run from the challenge itself. */
function SpeedRow() {
  const speed = useSim((s) => s.speed)
  const running = useSim((s) => s.running)
  const t = useSim((s) => s.snap.t)
  const setSpeed = useSim((s) => s.setSpeed)
  const setRunning = useSim((s) => s.setRunning)
  return (
    <div className="flex items-center gap-1">
      <span className="text-slate-400">Simulation</span>
      <button className={`btn px-2 ${running ? '' : 'btn-on'}`} onClick={() => setRunning(!running)}>
        {running ? '❚❚' : '▶'}
      </button>
      {[1, 10, 60].map((x) => (
        <button key={x} className={`btn px-2 ${speed === x ? 'btn-on' : ''}`} onClick={() => setSpeed(x)}>
          {x}×
        </button>
      ))}
      <span className="num ml-auto text-slate-400">t = {Math.floor(t / 60)}:{String(Math.floor(t % 60)).padStart(2, '0')}</span>
    </div>
  )
}

function AssignmentView({ m }: { m: Module }) {
  const a = m.assignment
  const ok = useAppStore((s) => !!s.learn.assignment[m.id])
  const note = useAppStore((s) => s.learn.notes[m.id] ?? '')
  const setLearn = useAppStore((s) => s.setLearn)
  const [val, setVal] = useState('')
  const [tries, setTries] = useState(0)
  const [result, setResult] = useState<boolean | null>(null)
  const [show, setShow] = useState(false)
  const check = () => {
    const good = assignmentCorrect(m, parseFloat(val))
    setResult(good)
    setTries(tries + 1)
    if (good) setLearn((p) => ({ ...p, assignment: { ...p.assignment, [m.id]: true } }))
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="rounded border border-white/10 bg-white/[0.03] p-2">
        <p className="mb-1 text-slate-200">{a.brief}</p>
        <div className="panel-h mt-1">Given</div>
        <ul className="list-disc pl-4 text-slate-300">
          {a.given.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
        <p className="mt-1 font-semibold text-cyan-100">{a.ask}</p>
      </div>
      <div className="flex items-center gap-1.5">
        <input
          type="number"
          step="any"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && check()}
          placeholder="your answer"
          className="num w-32 rounded border border-white/10 bg-black/30 px-1.5 py-1"
        />
        <span className="text-slate-400">{a.unit}</span>
        <button className="btn btn-on" disabled={val.trim() === ''} onClick={check}>
          Check
        </button>
        {ok && <span className="ml-auto text-emerald-300">✓ solved</span>}
      </div>
      {result === false && <p className="text-amber-200">Not within tolerance (± {a.tol} {a.unit}). Check units and rounding.</p>}
      {result === true && <p className="text-emerald-300">Correct.</p>}
      {(ok || tries >= 2) && (
        <button className="btn self-start" onClick={() => setShow(!show)}>
          {show ? 'Hide' : 'Show'} worked solution
        </button>
      )}
      {!ok && tries < 2 && <p className="text-[10px] text-slate-500">The worked solution appears after a correct answer or two attempts.</p>}
      {show && (
        <ol className="list-decimal space-y-0.5 rounded bg-black/30 p-2 pl-6 text-slate-300">
          {a.solution.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )}
      <label className="flex flex-col gap-1">
        <span className="panel-h">Reflection (saved, not graded)</span>
        <span className="text-slate-400">{a.reflect}</span>
        <textarea
          value={note}
          onChange={(e) => setLearn((p) => ({ ...p, notes: { ...p.notes, [m.id]: e.target.value } }))}
          rows={3}
          className="rounded border border-white/10 bg-black/30 p-1.5 text-slate-200"
        />
      </label>
    </div>
  )
}
