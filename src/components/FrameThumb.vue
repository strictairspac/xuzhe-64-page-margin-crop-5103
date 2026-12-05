<script setup lang="ts">
import { computed } from 'vue'
import type { SafetyFrame, Tone } from '../core/types'
import { roundPercent } from '../domain/frame'

const props = withDefaults(defineProps<{
  frame: SafetyFrame
  tone?: Tone
  label?: string
}>(), { tone: 'warn', label: '' })

const rect = computed(() => ({
  x: Math.max(0, props.frame.left),
  y: Math.max(0, props.frame.top),
  width: Math.min(100, props.frame.right) - Math.max(0, props.frame.left),
  height: Math.min(100, props.frame.bottom) - Math.max(0, props.frame.top),
}))
const label = computed(() => props.label || `左${roundPercent(props.frame.left)} 上${roundPercent(props.frame.top)}`)
</script>

<template>
  <figure class="frame-thumb" :data-tone="tone">
    <svg class="frame-thumb-svg" viewBox="0 0 100 100" role="img" :aria-label="label">
      <rect class="frame-thumb-source" x="0.5" y="0.5" width="99" height="99" />
      <rect class="frame-thumb-box" :x="rect.x" :y="rect.y" :width="Math.max(0, rect.width)" :height="Math.max(0, rect.height)" />
      <text class="frame-thumb-tag" :x="rect.x + 1.5" :y="rect.y + 5.5">{{ label }}</text>
    </svg>
    <figcaption class="frame-thumb-coords">
      <span>左 <b>{{ roundPercent(frame.left) }}%</b></span>
      <span>上 <b>{{ roundPercent(frame.top) }}%</b></span>
      <span>右 <b>{{ roundPercent(frame.right) }}%</b></span>
      <span>下 <b>{{ roundPercent(frame.bottom) }}%</b></span>
    </figcaption>
  </figure>
</template>
