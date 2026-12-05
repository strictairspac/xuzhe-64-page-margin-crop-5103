import type {
  FrameChoice,
  FrameCommitCause,
  FrameEdge,
  FrameSubmission,
  SafetyFrame,
  Snapshot,
  State,
  Item,
  Parameters,
  Role,
} from './types'
import { readState, writeState } from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import {
  classifyPair,
  emptyFrameBoard,
  frameFromValues,
  framePatch,
  framesEqual,
  photoName,
  roundPercent,
  runSignBlockers,
  withEdge,
} from '../domain/frame'

const TAB_ID = 'tab-' + crypto.randomUUID().slice(0, 8)

export type FrameSubmitResult = {
  error?: string
  outcome?: 'waiting' | 'merged' | 'conflict'
  message: string
  choiceId?: string
  frame?: SafetyFrame
}

function edgeLabel(edge: FrameEdge): string {
  return { left: '左边', top: '顶边', right: '右边', bottom: '底边' }[edge]
}

function toCandidate(submission: FrameSubmission) {
  return {
    id: 'cand-' + submission.id,
    submissionId: submission.id,
    tabId: submission.tabId,
    at: submission.at,
    edge: submission.edge,
    value: submission.value,
    frame: submission.frame,
  }
}

/** 把一张照片的确定框写入状态：同步记录字段、前进修订号、追加留存记录。 */
function commitFrame(state: State, photoId: string, frame: SafetyFrame, cause: FrameCommitCause, extra: { choiceId?: string } = {}): State {
  const board = state.frames ?? emptyFrameBoard()
  const revision = (board.revisions[photoId] ?? 0) + 1
  const record = {
    id: crypto.randomUUID(),
    photoId,
    at: new Date().toISOString(),
    revision,
    frame,
    cause,
    ...(extra.choiceId ? { choiceId: extra.choiceId } : {}),
  }
  const values = framePatch(frame)
  const items = state.items.map(item =>
    item.id === photoId ? { ...item, values: { ...item.values, ...values } } : item,
  )
  return {
    ...state,
    items,
    frames: {
      ...board,
      revisions: { ...board.revisions, [photoId]: revision },
      frames: { ...board.frames, [photoId]: frame },
      commits: [record, ...board.commits],
    },
  }
}

export function createWorkspace() {
  const initial: State = readState() ?? {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    role: 'operator',
    frames: emptyFrameBoard(),
  }
  let current: State = initial.frames ? initial : { ...initial, frames: emptyFrameBoard() }
  const observers = new Set<() => void>()

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      for (const refresh of observers) refresh()
    }
    return error
  }

  /** 其他标签页写入同一存储后，由 storage 事件触发：重新读取并刷新本页。 */
  function reload() {
    const fresh = readState()
    if (!fresh) return
    const normalized: State = fresh.frames ? fresh : { ...fresh, frames: emptyFrameBoard() }
    try {
      if (JSON.stringify(normalized) === JSON.stringify(current)) return
    } catch {
      // 状态含不可序列化内容时直接刷新。
    }
    current = normalized
    for (const refresh of observers) refresh()
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    reload,
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      const existing = current.items.find(record => record.id === item.id)
      const frameChanged = existing
        ? !framesEqual(frameFromValues(existing.values), frameFromValues(item.values))
        : false
      let next: State = { ...current, items: current.items.map(record => record.id === item.id ? item : record) }
      if (frameChanged) {
        const board = current.frames ?? emptyFrameBoard()
        const frame = frameFromValues(item.values)
        const revision = (board.revisions[item.id] ?? 0) + 1
        const record = {
          id: crypto.randomUUID(),
          photoId: item.id,
          at: new Date().toISOString(),
          revision,
          frame,
          cause: 'record-edit' as const,
        }
        next = {
          ...next,
          frames: {
            ...board,
            revisions: { ...board.revisions, [item.id]: revision },
            frames: { ...board.frames, [item.id]: frame },
            commits: [record, ...board.commits],
          },
        }
      }
      return commit(next)
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const board = current.frames ?? emptyFrameBoard()
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          photoIds: items.map(item => item.id),
          frameRevs: Object.fromEntries(items.map(item => [item.id, board.revisions[item.id] ?? 0])),
          frameSnapshots: Object.fromEntries(items.map(item => [item.id, board.frames[item.id] ?? frameFromValues(item.values)])),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
      const blockers = runSignBlockers(run, current.frames)
      if (blockers.blocked.length) {
        const names = blockers.blocked.map(blocker => photoName(current.items, blocker.photoId)).join('、')
        return `照片「${names}」有两份待选取景尚未选定，这张照片的签发已暂停；请先在「输出裁幅」工作台选定取景。其他照片可照常交接。`
      }
      if (blockers.stale.length) {
        const names = blockers.stale.map(blocker => photoName(current.items, blocker.photoId)).join('、')
        return `照片「${names}」的安全框已更新，本份演算对应的旧裁幅已失效；请按选定的框重新演算后才能签发。`
      }
      const handoffs = [{ runId, at: new Date().toISOString(), note: note.trim() }, ...current.handoffs]
      return commit({ ...current, handoffs })
    },
    /**
     * 提交一个标签页对某张照片某条边的修改。
     * 与已有的未配对提交汇合后，按规则自动合并或生成两份待选取景。
     */
    submitFrameEdit(photoId: string, edge: FrameEdge, value: number): FrameSubmitResult {
      if (current.role === 'reader') return { message: '', error: '访客仅可查看，不能提交安全框修改。' }
      if (!Number.isFinite(value) || value < 0 || value > 100) {
        return { message: '', error: '边坐标需要是 0–100 之间的百分比数值。' }
      }
      const fresh = readState() ?? current
      const item = fresh.items.find(record => record.id === photoId)
      if (!item) return { message: '', error: '这张照片的记录不存在。' }
      const board = fresh.frames ?? emptyFrameBoard()
      const base = board.frames[photoId] ?? frameFromValues(item.values)
      const at = new Date().toISOString()
      const submission: FrameSubmission = {
        id: crypto.randomUUID(),
        photoId,
        tabId: TAB_ID,
        at,
        edge,
        value: roundPercent(value),
        frame: withEdge(base, edge, value),
        base,
      }
      const submissions = [...board.submissions, submission]
      const partner = [...submissions].reverse().find(record => record.photoId === photoId && !record.pairId && record.id !== submission.id)

      if (!partner) {
        const error = commit({ ...fresh, frames: { ...board, submissions } })
        return error
          ? { message: '', error }
          : {
              outcome: 'waiting',
              message: `已接收本标签页对${edgeLabel(edge)}（${roundPercent(value)}%）的修改，正在等待另一个标签页的提交汇合。`,
            }
      }

      const classification = classifyPair(
        partner.base ?? base,
        { edge: partner.edge, value: partner.value },
        { edge, value: submission.value },
      )
      const pairId = crypto.randomUUID()
      const pairedSubmissions = submissions.map(record =>
        record.id === submission.id || record.id === partner.id ? { ...record, pairId } : record,
      )

      if (classification.status === 'merged') {
        let next: State = { ...fresh, frames: { ...board, submissions: pairedSubmissions } }
        next = commitFrame(next, photoId, classification.frame, 'merged-pair')
        const error = commit(next)
        return error ? { message: '', error } : { outcome: 'merged', message: classification.message, frame: classification.frame }
      }

      const choice: FrameChoice = {
        id: pairId,
        photoId,
        createdAt: at,
        status: 'pending',
        reason: classification.reason,
        detail: classification.message,
        base: partner.base ?? base,
        candidates: [toCandidate(partner), toCandidate(submission)],
      }
      const next: State = {
        ...fresh,
        frames: { ...board, submissions: pairedSubmissions, choices: [choice, ...board.choices] },
      }
      const error = commit(next)
      return error ? { message: '', error } : { outcome: 'conflict', choiceId: pairId, message: classification.message }
    },
    /** 复核员在工作台从两份取景中选定一份；选定后重算裁幅方可签发。 */
    chooseFrame(choiceId: string, candidateId: string): string {
      if (current.role === 'reader') return '访客仅可查看，不能选取景。'
      const fresh = readState() ?? current
      const board = fresh.frames ?? emptyFrameBoard()
      const choice = board.choices.find(record => record.id === choiceId)
      if (!choice) return '这份待选取景已经不存在，请刷新工作台。'
      if (choice.status !== 'pending') return '这两份取景已经选定，无需重复操作。'
      const candidate = choice.candidates.find(record => record.id === candidateId)
      if (!candidate) return '请从两份取景中选择一份。'
      const resolvedChoice: FrameChoice = {
        ...choice,
        status: 'selected',
        selectedCandidateId: candidate.id,
        resolvedAt: new Date().toISOString(),
      }
      let next: State = {
        ...fresh,
        frames: { ...board, choices: board.choices.map(record => (record.id === choiceId ? resolvedChoice : record)) },
      }
      next = commitFrame(next, choice.photoId, candidate.frame, 'reviewer-choice', { choiceId })
      return commit(next)
    },
    /** 供界面读取某照片当前框的边值。 */
    frameEdge(photoId: string, edge: FrameEdge): number {
      const board = current.frames ?? emptyFrameBoard()
      const item = current.items.find(record => record.id === photoId)
      const frame = board.frames[photoId] ?? (item ? frameFromValues(item.values) : undefined)
      return frame ? frame[edge] : 0
    },
  }
}

export const workspace = createWorkspace()
