export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  result: Result
  /** 本次演算覆盖的照片记录 id（旧快照缺省时可从 inputs 末尾解析）。 */
  photoIds?: string[]
  /** 演算时各照片已提交安全框的修订号，用于判定旧裁幅是否失效。 */
  frameRevs?: Record<string, number>
  /** 演算时各照片实际使用的安全框（百分比坐标），签发凭证按当时的框留存。 */
  frameSnapshots?: Record<string, SafetyFrame>
}
export type Handoff = { runId: string; at: string; note: string }

/** 安全框四条边在源图百分比坐标系中的边界坐标。 */
export type FrameEdge = 'left' | 'top' | 'right' | 'bottom'
export type SafetyFrame = { left: number; top: number; right: number; bottom: number }

/** 一个标签页对某条边的一次提交（候选框 = 基准框只替换该边）。 */
export type FrameSubmission = {
  id: string
  photoId: string
  tabId: string
  at: string
  edge: FrameEdge
  /** 被修改边的新坐标（0–100 百分比）。 */
  value: number
  /** 该标签页提交后得到的完整取景。 */
  frame: SafetyFrame
  /** 提交时所依据的共同基准框。 */
  base: SafetyFrame
  /** 汇合后归属的配对 id（自动合并记录或待选取景 id）。 */
  pairId?: string
}

export type FrameCandidate = {
  id: string
  submissionId: string
  tabId: string
  at: string
  edge: FrameEdge
  value: number
  frame: SafetyFrame
}

export type FrameChoiceReason = 'same-edge' | 'crossed' | 'out-of-range'
export type FrameChoice = {
  id: string
  photoId: string
  createdAt: string
  status: 'pending' | 'selected'
  reason: FrameChoiceReason
  /** 面向复核员的中文冲突说明。 */
  detail: string
  base: SafetyFrame
  /** 始终保留两份取景，供复核员二选一。 */
  candidates: [FrameCandidate, FrameCandidate]
  selectedCandidateId?: string
  resolvedAt?: string
}

export type FrameCommitCause = 'merged-pair' | 'reviewer-choice' | 'record-edit'
export type FrameCommit = {
  id: string
  photoId: string
  at: string
  revision: number
  frame: SafetyFrame
  cause: FrameCommitCause
  choiceId?: string
}

/** 双标签页安全框协同的持久化看板，随工作台状态一起存入浏览器存储。 */
export type FrameBoard = {
  submissions: FrameSubmission[]
  choices: FrameChoice[]
  commits: FrameCommit[]
  /** 每张照片当前安全框修订号，每次框被确定（合并/选定/改记录）加一。 */
  revisions: Record<string, number>
  /** 每张照片最近一次确定的协同安全框。 */
  frames: Record<string, SafetyFrame>
}

export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role; frames?: FrameBoard }
