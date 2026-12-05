import { meta } from './workspace'
import { normalizeFrameBoard } from '../domain/frame'
import type { State } from './types'

export const stateKey = meta.slug + ':workspace:v1'

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(stateKey) ?? 'null') as State | null
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    if (data.frames) {
      const board = normalizeFrameBoard(data.frames)
      if (board) data.frames = board
      else delete data.frames
    }
    return data
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(stateKey, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
