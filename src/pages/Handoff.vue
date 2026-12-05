<script setup lang="ts">
import { computed, ref } from 'vue'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { boardOf, frameSummary, pendingChoices, photoName, runSignBlockers } from '../domain/frame'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'
import type { Snapshot, Tone } from '../core/types'

const app = useWorkspace()
const selected = ref('')
const note = ref('')
const error = ref('')
const run = computed(() => app.state.runs.find(row => row.id === selected.value) ?? app.state.runs[0])
const signed = computed(() => app.state.handoffs.find(item => item.runId === run.value?.id))
const board = computed(() => boardOf(app.state))
const pendingCount = computed(() => pendingChoices(board.value).length)
const blockers = computed(() => (run.value ? runSignBlockers(run.value, board.value) : { blocked: [], stale: [] }))
const blockedNames = computed(() => blockers.value.blocked.map(blocker => photoName(app.state.items, blocker.photoId)).join('、'))
const staleNames = computed(() => blockers.value.stale.map(blocker => photoName(app.state.items, blocker.photoId)).join('、'))

function choose(id: string) {
  selected.value = id
  note.value = ''
  error.value = ''
}

function handoffOf(runId: string) {
  return app.state.handoffs.find(item => item.runId === runId)
}

function rowStatus(row: Snapshot): { tone: Tone; text: string } {
  if (handoffOf(row.id)) return { tone: 'good', text: '已签发凭证' }
  const guard = runSignBlockers(row, board.value)
  if (guard.blocked.length) return { tone: 'warn', text: '含待选取景·暂停签发' }
  if (guard.stale.length) return { tone: 'warn', text: '旧裁幅已失效' }
  return { tone: 'good', text: '可签发' }
}

function voucherFrames(row: Snapshot | undefined) {
  if (!row?.frameSnapshots) return []
  return Object.entries(row.frameSnapshots).map(([photoId, frame]) => ({
    photoId,
    name: photoName(app.state.items, photoId),
    summary: frameSummary(frame),
  }))
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[3]" hint="检查输入快照和演算结论，签发并导出交接凭证。" />

    <div v-if="pendingCount" class="panel handoff-pending-banner" data-testid="handoff-pending-banner" role="alert">
      <StatusPill tone="warn">{{ pendingCount }} 份待选取景</StatusPill>
      <p>同一照片的两份取景尚未由复核员选定，相关照片的签发已暂停；其余照片的演算与交接不受影响。</p>
      <RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}选取景 →</RouterLink>
    </div>

    <div v-if="run" class="work-grid">
      <div class="result-stack">
        <section class="panel"><h2>演算历史</h2><div class="run-list">
          <button v-for="row in app.state.runs" :key="row.id" class="run-choice" :aria-pressed="run.id === row.id" @click="choose(row.id)">
            <strong>{{ row.scenario }}</strong><small>{{ rowTime(row.at) }} · {{ row.inputs.length }} 条输入</small>
            <StatusPill :tone="rowStatus(row).tone" :data-testid="'run-status-' + row.id">{{ rowStatus(row).text }}</StatusPill>
          </button>
        </div></section>
        <section class="panel">
          <div class="actions"><h2>交接凭证</h2><StatusPill :tone="signed ? 'good' : 'neutral'">{{ signed ? '已签发' : '待签发' }}</StatusPill></div>

          <div v-if="!signed && blockers.blocked.length" class="sign-guard sign-guard-blocked" data-testid="sign-blocked" role="alert">
            <strong>这张照片的签发已暂停。</strong>
            <p>照片「{{ blockedNames }}」存在两份待选取景，选定前不能签发；其他照片可照常交接。</p>
            <RouterLink class="app-link" to="/workbench">在工作台保留的两份取景中选定 →</RouterLink>
          </div>
          <div v-else-if="!signed && blockers.stale.length" class="sign-guard sign-guard-stale" data-testid="sign-stale" role="alert">
            <strong>受影响的旧裁幅已失效。</strong>
            <p>照片「{{ staleNames }}」的安全框在本次演算之后更新，必须按选定的框重新演算后才能签发。</p>
            <RouterLink class="app-link" to="/workbench">回到工作台按新框重算 →</RouterLink>
          </div>

          <p v-if="signed" class="signed-note">{{ signed.note }}<br /><small>{{ rowTime(signed.at) }}</small></p>
          <details v-if="signed && voucherFrames(run).length" class="voucher-frames" data-testid="voucher-frames">
            <summary>凭证留存的安全框（按签发当时的框）</summary>
            <ul><li v-for="frame in voucherFrames(run)" :key="frame.photoId"><strong>{{ frame.name }}</strong> · {{ frame.summary }}</li></ul>
          </details>
          <label v-else-if="!signed" class="field"><span>交接说明</span><textarea v-model="note" rows="3" :disabled="app.state.role !== 'reviewer'" /></label>
          <div class="actions action-row">
            <AppButton v-if="!signed" primary :disabled="app.state.role !== 'reviewer'" @click="error = workspace.sign(run.id, note)">{{ meta.handoff }}</AppButton>
            <AppButton :disabled="!signed || app.state.role === 'reader'" @click="exportHandoff(run, signed)">导出凭证</AppButton>
          </div>
          <p v-if="error" class="feedback" role="alert" data-testid="sign-error">{{ error }}</p>
          <p v-if="!signed && app.state.role !== 'reviewer'">请切换到复核员签发。</p>
        </section>
      </div>
      <ResultPanel :result="run.result" />
    </div>
    <section v-else class="empty">暂无结果。<RouterLink class="app-link" to="/workbench">前往{{ meta.modules[2] }}</RouterLink></section>
  </main>
</template>
