import type {
  FrameBoard,
  FrameChoice,
  FrameEdge,
  FrameSubmission,
  InputValue,
  Item,
  SafetyFrame,
  Snapshot,
} from '../core/types'

export const FRAME_EDGES: FrameEdge[] = ['left', 'top', 'right', 'bottom']

export const EDGE_LABELS: Record<FrameEdge, string> = {
  left: '左边',
  top: '顶边',
  right: '右边',
  bottom: '底边',
}

/** 百分比坐标允许的最小框尺寸（与记录字段 boxW/boxH 的下限一致）。 */
export const MIN_FRAME_SPAN = 1
const EPS = 1e-6

export function roundPercent(value: number): number {
  return Math.round(value * 100) / 100
}

export function emptyFrameBoard(): FrameBoard {
  return { submissions: [], choices: [], commits: [], revisions: {}, frames: {} }
}

export function boardOf(state: { frames?: FrameBoard } | undefined): FrameBoard {
  return state?.frames ?? emptyFrameBoard()
}

/** 由记录中的 left/top/boxW/boxH（均为源图百分比）推导四条边坐标。 */
export function frameFromValues(values: Record<string, InputValue>): SafetyFrame {
  const left = Number(values.left)
  const top = Number(values.top)
  const width = Number(values.boxW)
  const height = Number(values.boxH)
  return { left, top, right: left + width, bottom: top + height }
}

/** 把四条边坐标写回记录字段（left/top/boxW/boxH）。 */
export function framePatch(frame: SafetyFrame): Pick<Item['values'], 'left' | 'top' | 'boxW' | 'boxH'> {
  return {
    left: roundPercent(frame.left),
    top: roundPercent(frame.top),
    boxW: roundPercent(frame.right - frame.left),
    boxH: roundPercent(frame.bottom - frame.top),
  }
}

export function edgeValue(frame: SafetyFrame, edge: FrameEdge): number {
  return frame[edge]
}

/** 在基准框上替换某一条边，得到该标签页提交的完整取景。 */
export function withEdge(base: SafetyFrame, edge: FrameEdge, value: number): SafetyFrame {
  return { ...base, [edge]: roundPercent(value) }
}

export function framesEqual(a: SafetyFrame | undefined, b: SafetyFrame | undefined): boolean {
  if (!a || !b) return a === b
  return FRAME_EDGES.every(edge => Math.abs(a[edge] - b[edge]) <= EPS)
}

/** 两个框之间发生变化的边（按坐标差判定）。 */
export function changedEdges(base: SafetyFrame, candidate: SafetyFrame): FrameEdge[] {
  return FRAME_EDGES.filter(edge => Math.abs(base[edge] - candidate[edge]) > EPS)
}

/** 框是否仍是位于源图 0–100% 内、边不交叉的闭合矩形。 */
export function isValidFrame(frame: SafetyFrame): boolean {
  const values = FRAME_EDGES.map(edge => frame[edge])
  if (!values.every(Number.isFinite)) return false
  if (frame.left < -EPS || frame.top < -EPS || frame.right > 100 + EPS || frame.bottom > 100 + EPS) return false
  return frame.right - frame.left >= MIN_FRAME_SPAN - EPS && frame.bottom - frame.top >= MIN_FRAME_SPAN - EPS
}

export function frameSummary(frame: SafetyFrame): string {
  return `左 ${roundPercent(frame.left)}% · 上 ${roundPercent(frame.top)}% · 右 ${roundPercent(frame.right)}% · 下 ${roundPercent(frame.bottom)}%`
}

export type PairClassification =
  | { status: 'merged'; kind: 'merged'; frame: SafetyFrame; edges: [FrameEdge, FrameEdge]; message: string }
  | {
      status: 'conflict'
      kind: FrameChoice['reason']
      reason: FrameChoice['reason']
      edges: [FrameEdge, FrameEdge]
      combined: SafetyFrame
      message: string
    }

/**
 * 汇合两个标签页对同一张照片安全框的边修改。
 *
 * 规则（六寸印样协同）：
 * 1. 两边落在不同的边上，且合并后的四条边仍能围成闭合框 → 两处修改都保留（自动合并）。
 * 2. 两边改的是同一条边 → 冲突，保留两份取景供复核员选。
 * 3. 边不同但合并后对边交叉（或越界），合不起来 → 冲突，保留两份取景。
 */
export function classifyPair(
  base: SafetyFrame,
  first: { edge: FrameEdge; value: number },
  second: { edge: FrameEdge; value: number },
): PairClassification {
  const ea = first.edge
  const eb = second.edge
  const la = EDGE_LABELS[ea]
  const lb = EDGE_LABELS[eb]

  if (ea === eb) {
    return {
      status: 'conflict',
      kind: 'same-edge',
      reason: 'same-edge',
      edges: [ea, eb],
      combined: withEdge(base, ea, second.value),
      message: `两个标签页同时修改了同一条边（${la}）：${roundPercent(base[ea])}% → ${roundPercent(first.value)}% 与 ${roundPercent(second.value)}%，两处改法不能自动合并。工作台保留两份取景，请复核员选定。`,
    }
  }

  const combined: SafetyFrame = { ...base, [ea]: roundPercent(first.value), [eb]: roundPercent(second.value) }

  if (!Number.isFinite(combined.left) || !Number.isFinite(combined.top) || !Number.isFinite(combined.right) || !Number.isFinite(combined.bottom)) {
    return {
      status: 'conflict',
      kind: 'out-of-range',
      reason: 'out-of-range',
      edges: [ea, eb],
      combined,
      message: `两处修改（${la}、${lb}）合并后出现无效坐标，合起来不能围成框。工作台保留两份取景，请复核员选定。`,
    }
  }

  if (combined.left >= combined.right - EPS) {
    return {
      status: 'conflict',
      kind: 'crossed',
      reason: 'crossed',
      edges: [ea, eb],
      combined,
      message: `两条边交叉了：${la}移到 ${roundPercent(combined.left)}%，${lb}在 ${roundPercent(combined.right)}%，左界不小于右界，合并后围不成框。工作台保留两份取景，请复核员选定。`,
    }
  }
  if (combined.top >= combined.bottom - EPS) {
    return {
      status: 'conflict',
      kind: 'crossed',
      reason: 'crossed',
      edges: [ea, eb],
      combined,
      message: `两条边交叉了：${la}移到 ${roundPercent(combined.top)}%，${lb}在 ${roundPercent(combined.bottom)}%，上界不小于下界，合并后围不成框。工作台保留两份取景，请复核员选定。`,
    }
  }
  if (combined.left < -EPS || combined.top < -EPS || combined.right > 100 + EPS || combined.bottom > 100 + EPS) {
    return {
      status: 'conflict',
      kind: 'out-of-range',
      reason: 'out-of-range',
      edges: [ea, eb],
      combined,
      message: `两处修改（${la}、${lb}）合并后超出源图 0–100% 范围，合起来不能围成框。工作台保留两份取景，请复核员选定。`,
    }
  }

  return {
    status: 'merged',
    kind: 'merged',
    frame: combined,
    edges: [ea, eb],
    message: `两处修改分别落在${la}与${lb}，合起来仍能围成完整安全框（${frameSummary(combined)}），两处修改都已留下。受影响的旧裁幅将按新框重算。`,
  }
}

/** 尚未选定的待选取景（中断恢复后据此重新呈现两份取景）。 */
export function pendingChoices(board: FrameBoard | undefined): FrameChoice[] {
  return (board?.choices ?? []).filter(choice => choice.status === 'pending')
}

export function pendingChoiceForPhoto(board: FrameBoard | undefined, photoId: string): FrameChoice | undefined {
  return pendingChoices(board).find(choice => choice.photoId === photoId)
}

/** 从演算快照解析覆盖的照片 id（兼容没有 photoIds 的历史快照）。 */
export function runPhotoIds(run: Snapshot): string[] {
  if (Array.isArray(run.photoIds) && run.photoIds.length) return [...run.photoIds]
  return run.inputs
    .map(input => input.includes(' · ') ? input.split(' · ').at(-1) ?? '' : '')
    .filter(Boolean)
}

export type RunBlocker = {
  blocked: { photoId: string; choice: FrameChoice }[]
  stale: { photoId: string; fromRev: number; toRev: number }[]
}

/**
 * 签发前检查：
 * - 覆盖照片存在未选定的两份取景 → 该照片签发暂停；
 * - 演算之后安全框修订号前进 → 旧裁幅失效，必须按选定的框重算。
 */
export function runSignBlockers(run: Snapshot, board: FrameBoard | undefined): RunBlocker {
  const blocked: RunBlocker['blocked'] = []
  const stale: RunBlocker['stale'] = []
  for (const photoId of runPhotoIds(run)) {
    const choice = pendingChoiceForPhoto(board, photoId)
    if (choice) blocked.push({ photoId, choice })
    const currentRev = board?.revisions[photoId] ?? 0
    const runRev = run.frameRevs?.[photoId] ?? 0
    if (currentRev > runRev) stale.push({ photoId, fromRev: runRev, toRev: currentRev })
  }
  return { blocked, stale }
}

export function photoName(items: Item[], photoId: string): string {
  return items.find(item => item.id === photoId)?.name ?? photoId
}

/** 防御式规范化持久化的看板，损坏时回退为空看板。 */
export function normalizeFrameBoard(raw: unknown): FrameBoard | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const data = raw as Partial<FrameBoard>
  if (!Array.isArray(data.submissions) || !Array.isArray(data.choices) || !Array.isArray(data.commits)) return undefined
  return {
    submissions: data.submissions.filter(isFrameSubmission),
    choices: data.choices.filter(isFrameChoice),
    commits: data.commits.filter(commit => !!commit && typeof commit.id === 'string' && typeof commit.photoId === 'string'),
    revisions: data.revisions && typeof data.revisions === 'object' ? data.revisions : {},
    frames: data.frames && typeof data.frames === 'object' ? data.frames : {},
  }
}

function isFrameSubmission(value: unknown): value is FrameSubmission {
  const s = value as FrameSubmission | null
  return !!s && typeof s.id === 'string' && typeof s.photoId === 'string' && FRAME_EDGES.includes(s.edge) && !!s.frame
}

function isFrameChoice(value: unknown): value is FrameChoice {
  const c = value as FrameChoice | null
  return !!c && typeof c.id === 'string' && typeof c.photoId === 'string' && Array.isArray(c.candidates) && c.candidates.length === 2
}
