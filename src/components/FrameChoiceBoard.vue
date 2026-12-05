<script setup lang="ts">
import { computed, ref } from 'vue'
import { useWorkspace, workspace } from '../store'
import { EDGE_LABELS, boardOf, pendingChoices, photoName } from '../domain/frame'
import { rowTime } from '../core/workspace'
import FrameThumb from './FrameThumb.vue'
import type { FrameChoice } from '../core/types'

const app = useWorkspace()
const board = computed(() => boardOf(app.state))
const pending = computed(() => pendingChoices(board.value))
const resolved = computed(() => board.value.choices.filter(choice => choice.status === 'selected').slice(0, 5))
const mergedCommits = computed(() => board.value.commits.filter(commit => commit.cause === 'merged-pair').slice(0, 5))
const reader = computed(() => app.state.role === 'reader')

const messages = ref<Record<string, string>>({})
const lastDecision = ref('')

function nameOf(photoId: string) {
  return photoName(app.state.items, photoId)
}

function candidateLabel(choice: FrameChoice, candidateId: string): string {
  const index = choice.candidates.findIndex(candidate => candidate.id === candidateId)
  return index === 0 ? 'A' : 'B'
}

function pick(choice: FrameChoice, candidateId: string) {
  lastDecision.value = ''
  const error = workspace.chooseFrame(choice.id, candidateId)
  if (error) {
    messages.value = { ...messages.value, [choice.id]: error }
    return
  }
  const label = candidateLabel(choice, candidateId)
  messages.value = { ...messages.value, [choice.id]: '' }
  lastDecision.value = `已采用取景 ${label}：照片「${nameOf(choice.photoId)}」的安全框按所选框留存，旧裁幅已失效。请在下方演算方案中按选定的框重新演算，通过后才能签发。`
  document.getElementById('crop-calc')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function scrollToCalc() {
  document.getElementById('crop-calc')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <section class="frame-board" data-testid="frame-choice-board" aria-labelledby="frame-board-title">
    <div class="frame-board-head panel">
      <div>
        <h2 id="frame-board-title">工作台 · 待选取景复核</h2>
        <p>两个标签页对同一张照片的安全框修改若改了同一条边、或合并后两条边交叉，这里保留<strong>两份取景</strong>供复核员选定。选定前该照片暂停签发，其他照片照常交接；选定后受影响的旧裁幅失效，需按新框重算。</p>
      </div>
      <StatusPill :tone="pending.length ? 'warn' : 'good'">{{ pending.length ? pending.length + ' 份待选取景' : '暂无待选取景' }}</StatusPill>
    </div>

    <p v-if="lastDecision" class="frame-decision-banner" role="status" data-testid="frame-decision-ok">{{ lastDecision }}
      <AppButton class="small-button" @click="scrollToCalc">去重新演算</AppButton>
    </p>

    <div v-if="!pending.length" class="panel frame-board-empty" data-testid="frame-choice-empty">
      没有待选取景。同一照片的两处边修改若互不冲突且仍能围成框，会自动合并并保留两处修改；冲突时才会在此出现两份候选。
    </div>

    <article v-for="choice in pending" :key="choice.id" class="panel frame-choice"
      :data-choice-id="choice.id" :data-reason="choice.reason" data-testid="frame-choice">
      <header class="frame-choice-head">
        <div>
          <h3>{{ nameOf(choice.photoId) }}<span class="frame-choice-id"> · {{ choice.photoId }}</span></h3>
          <p class="frame-choice-detail" data-testid="frame-choice-detail">{{ choice.detail }}</p>
          <small>提交时间 {{ rowTime(choice.createdAt) }} · 两份取景已持久化，中断恢复后仍可在此找到</small>
        </div>
        <StatusPill tone="warn">待复核员选定</StatusPill>
      </header>

      <div class="frame-candidates">
        <article v-for="(candidate, index) in choice.candidates" :key="candidate.id" class="frame-candidate"
          :data-candidate-id="candidate.id" data-testid="frame-candidate">
          <div class="frame-candidate-title">
            <span class="candidate-letter" :data-letter="index === 0 ? 'A' : 'B'">{{ index === 0 ? '取景 A' : '取景 B' }}</span>
            <span>{{ EDGE_LABELS[candidate.edge] }}调整至 {{ candidate.value }}%</span>
            <small>{{ candidate.tabId }} · {{ rowTime(candidate.at) }}</small>
          </div>
          <FrameThumb :frame="candidate.frame" tone="warn" />
          <AppButton primary class="frame-pick" :disabled="reader"
            :data-testid="'frame-pick-' + index"
            @click="pick(choice, candidate.id)">采用取景 {{ index === 0 ? 'A' : 'B' }}</AppButton>
          <p v-if="reader" class="frame-role-hint">请切换到复核员（或录入员演示身份）后选定。</p>
        </article>
      </div>
      <p v-if="messages[choice.id]" class="feedback" role="alert" data-testid="frame-pick-error">{{ messages[choice.id] }}</p>
    </article>

    <div v-if="resolved.length || mergedCommits.length" class="frame-history-grid">
      <section v-if="mergedCommits.length" class="panel frame-history" data-testid="frame-merge-history">
        <h3>已自动合并的两处修改</h3>
        <ul>
          <li v-for="commit in mergedCommits" :key="commit.id">
            <span class="frame-history-name">{{ nameOf(commit.photoId) }}</span>
            <span class="frame-history-frame">第 {{ commit.revision }} 版框：左 {{ commit.frame.left }}% · 上 {{ commit.frame.top }}% · 右 {{ commit.frame.right }}% · 下 {{ commit.frame.bottom }}%</span>
            <small>{{ rowTime(commit.at) }}</small>
          </li>
        </ul>
      </section>
      <section v-if="resolved.length" class="panel frame-history" data-testid="frame-decision-history">
        <h3>已完成的取景选定</h3>
        <ul>
          <li v-for="choice in resolved" :key="choice.id">
            <span class="frame-history-name">{{ nameOf(choice.photoId) }}</span>
            <span>采用{{ candidateLabel(choice, choice.selectedCandidateId ?? '') === 'A' ? '取景 A' : '取景 B' }}</span>
            <small v-if="choice.resolvedAt">{{ rowTime(choice.resolvedAt) }}</small>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>
