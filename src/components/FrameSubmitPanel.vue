<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useWorkspace, workspace } from '../store'
import {
  EDGE_LABELS,
  FRAME_EDGES,
  boardOf,
  frameFromValues,
  roundPercent,
} from '../domain/frame'
import { rowTime } from '../core/workspace'
import type { FrameEdge } from '../core/types'

const app = useWorkspace()
const board = computed(() => boardOf(app.state))
const photos = computed(() => app.state.items)

const preferred = photos.value.find(item => item.group === '六寸印样')?.id ?? photos.value[0]?.id ?? ''
const photoId = ref(preferred)
const edge = ref<FrameEdge>('left')
const value = ref<number>(currentEdgeValue())
const feedback = ref<{ tone: 'good' | 'warn' | 'neutral'; text: string } | null>(null)

const selectedItem = computed(() => photos.value.find(item => item.id === photoId.value))
const currentFrame = computed(() => {
  const item = selectedItem.value
  if (!item) return undefined
  return board.value.frames[photoId.value] ?? frameFromValues(item.values)
})
const recentSubmissions = computed(() =>
  board.value.submissions
    .filter(submission => submission.photoId === photoId.value)
    .slice(-6)
    .reverse(),
)
const reader = computed(() => app.state.role === 'reader')

function currentEdgeValue(): number {
  const item = photos.value.find(record => record.id === photoId.value)
  if (!item) return 0
  const frame = boardOf(app.state).frames[photoId.value] ?? frameFromValues(item.values)
  return roundPercent(frame[edge.value])
}

function choosePhoto(id: string) {
  photoId.value = id
  edge.value = 'left'
  value.value = currentEdgeValue()
  feedback.value = null
}

function onPhotoChange(event: Event) {
  choosePhoto((event.target as HTMLSelectElement).value)
}

function onValueInput(event: Event) {
  value.value = Number((event.target as HTMLInputElement).value)
}

function chooseEdge(next: FrameEdge) {
  edge.value = next
  value.value = currentEdgeValue()
  feedback.value = null
}

watch(photoId, () => {
  if (!photos.value.some(item => item.id === photoId.value)) photoId.value = photos.value[0]?.id ?? ''
})

function submit() {
  const numeric = typeof value.value === 'number' && Number.isFinite(value.value) ? value.value : Number(value.value)
  const result = workspace.submitFrameEdit(photoId.value, edge.value, numeric)
  if (result.error) {
    feedback.value = { tone: 'warn', text: result.error }
    return
  }
  feedback.value = {
    tone: result.outcome === 'conflict' ? 'warn' : 'good',
    text: result.message,
  }
  value.value = currentEdgeValue()
}

function submissionStatus(pairId?: string): string {
  return pairId ? '已汇合' : '等待另一标签页'
}
</script>

<template>
  <section class="panel frame-submit-panel" data-testid="frame-submit-panel" aria-labelledby="frame-submit-title">
    <div class="frame-panel-head">
      <div>
        <h2 id="frame-submit-title">安全框边提交 · 双标签页协同</h2>
        <p>修六寸印样时，两个标签页可能同时提交同一张照片的安全框。每个标签页只改一条边：两处落在不同边上且合起来仍能围成框，系统自动保留两处修改；改了同一条边，或合并后两条边交叉，就把两份取景送到「输出裁幅」工作台供复核员选定。</p>
      </div>
      <StatusPill :tone="reader ? 'neutral' : 'good'">{{ reader ? '访客只读' : '可提交边修改' }}</StatusPill>
    </div>

    <form class="frame-submit-form" novalidate @submit.prevent="submit">
      <label class="field frame-photo-field"><span>照片</span>
        <select data-testid="frame-photo" :value="photoId" :disabled="reader" @change="onPhotoChange">
          <option v-for="item in photos" :key="item.id" :value="item.id">{{ item.group }} · {{ item.name }}（{{ item.id }}）</option>
        </select>
      </label>

      <fieldset class="edge-picker" :disabled="reader">
        <legend>本次修改的边（每标签页一条）</legend>
        <div class="edge-buttons" role="group" aria-label="选择安全框的边">
          <button v-for="itemEdge in FRAME_EDGES" :key="itemEdge" type="button"
            class="edge-button" :class="{ active: edge === itemEdge }" :aria-pressed="edge === itemEdge"
            :data-testid="'frame-edge-' + itemEdge" @click="chooseEdge(itemEdge)">
            {{ EDGE_LABELS[itemEdge] }}
          </button>
        </div>
      </fieldset>

      <label class="field frame-value-field"><span>{{ EDGE_LABELS[edge] }}新坐标 <small>源图百分比 0–100</small></span>
        <input data-testid="frame-value" type="number" min="0" max="100" step="1" :value="value" :disabled="reader"
          @input="onValueInput" />
      </label>

      <div class="frame-submit-actions">
        <AppButton primary type="submit" data-testid="frame-submit" :disabled="reader || !photoId">提交这条边的修改</AppButton>
        <RouterLink class="app-link" to="/workbench">去工作台看待选取景 →</RouterLink>
      </div>
    </form>

    <p v-if="feedback" class="frame-feedback" :data-tone="feedback.tone" role="status" data-testid="frame-feedback">{{ feedback.text }}</p>

    <div v-if="currentFrame" class="frame-current" data-testid="frame-current">
      <span class="frame-current-label">当前生效框</span>
      <span class="frame-chip">左 {{ roundPercent(currentFrame.left) }}%</span>
      <span class="frame-chip">上 {{ roundPercent(currentFrame.top) }}%</span>
      <span class="frame-chip">右 {{ roundPercent(currentFrame.right) }}%</span>
      <span class="frame-chip">下 {{ roundPercent(currentFrame.bottom) }}%</span>
      <span v-if="board.revisions[photoId]" class="frame-rev">第 {{ board.revisions[photoId] }} 版框</span>
    </div>

    <div v-if="recentSubmissions.length" class="frame-log" data-testid="frame-submission-log">
      <h3>本照片的边提交记录</h3>
      <ul>
        <li v-for="record in recentSubmissions" :key="record.id" :data-submission-id="record.id">
          <span class="frame-log-time">{{ rowTime(record.at) }}</span>
          <span class="frame-log-tab">{{ record.tabId }}</span>
          <span class="frame-log-edge">{{ EDGE_LABELS[record.edge] }} → {{ roundPercent(record.value) }}%</span>
          <StatusPill :tone="record.pairId ? 'good' : 'neutral'">{{ submissionStatus(record.pairId) }}</StatusPill>
        </li>
      </ul>
    </div>
  </section>
</template>
