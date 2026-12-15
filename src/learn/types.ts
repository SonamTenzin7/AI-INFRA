/**
 * Curriculum model (Stage 8). Each module has the seven parts the spec asks for:
 * 3D demonstrations, engineering explanations, real-world examples, practical calculations,
 * knowledge checks, an interactive challenge (checked against the live simulation) and a short
 * engineering assignment (numeric, auto-checked, with a worked solution).
 */
import type { AlarmCfg } from '../sim/alarms'
import type { CoolingParams } from '../sim/cooling'
import type { Snapshot } from '../sim/engine'
import type { FaultParams } from '../sim/faults'
import type { ElecParams } from '../sim/power'
import type { DashTab } from '../store/useAppStore'

/** A step a 3D demonstration (or a challenge set-up) performs on the real app. */
export type Act =
  | { do: 'baseline' } // clear faults, default operating conditions, settle the simulation
  | { do: 'hall' }
  | { do: 'rack'; id: string }
  | { do: 'pull'; item: string }
  | { do: 'chassis' }
  | { do: 'cdu'; id: string; open?: boolean }
  | { do: 'inspect'; key: string; ctx?: string }
  | { do: 'cooling'; p: Partial<CoolingParams> }
  | { do: 'elec'; p: Partial<ElecParams> }
  | { do: 'faults'; p: Partial<FaultParams> }
  | { do: 'alarmCfg'; p: Partial<AlarmCfg> }
  | { do: 'ackAll' }
  | { do: 'dash'; tab: DashTab | null }
  | { do: 'speed'; x: number }
  | { do: 'gpu'; pick?: string }
  | { do: 'fly'; pos: [number, number, number]; target: [number, number, number] }

export interface Demo {
  title: string
  /** what the demo sets up and what to look at */
  text: string
  acts: Act[]
  observe: string[]
}

export interface CalcInput {
  id: string
  label: string
  unit: string
  min: number
  max: number
  step: number
  value: number
}

export interface CalcResult {
  value: number
  unit: string
  digits: number
  /** the formula with the numbers substituted */
  working: string
}

export interface Calc {
  title: string
  formula: string
  inputs: CalcInput[]
  compute: (v: Record<string, number>) => CalcResult
  note?: string
}

export interface Question {
  q: string
  options: string[]
  answer: number
  why: string
}

/** What a challenge step can look at: the live simulation and the user's view state. */
export interface Ctx {
  snap: Snapshot
  cp: CoolingParams
  ep: ElecParams
  f: FaultParams
  alarmCfg: AlarmCfg
  view: {
    selectedRackId: string | null
    pulledItemId: string | null
    chassisOpen: boolean
    doorOpen: boolean
    inspectKey: string | null
    selectedCduId: string | null
    cduOpen: boolean
    gpuSeen: string[]
  }
}

export interface Challenge {
  title: string
  brief: string
  /** optional scenario the challenge starts from */
  setup?: Act[]
  /** steps must be completed in order; each latches once true */
  steps: { label: string; test: (c: Ctx) => boolean }[]
  hint: string
  debrief: string
  /** one way to solve it, used by the automated tests (not shown in the UI) */
  solution?: { phases: { acts: Act[]; runS: number }[]; views?: Partial<Ctx['view']>[] }
}

export interface Assignment {
  brief: string
  given: string[]
  ask: string
  unit: string
  answer: number
  /** accepted absolute error */
  tol: number
  solution: string[]
  /** short written reflection (saved, not graded) */
  reflect: string
}

export interface Module {
  id: string
  n: number
  title: string
  minutes: number
  objectives: string[]
  lesson: { h: string; p: string[] }[]
  examples: { title: string; text: string }[]
  demos: Demo[]
  calcs: Calc[]
  quiz: Question[]
  challenge: Challenge
  assignment: Assignment
}

export const PASS_MARK = 0.8
