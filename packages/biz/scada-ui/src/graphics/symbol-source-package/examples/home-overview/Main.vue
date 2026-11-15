<script setup lang="ts">
import { computed } from 'vue'
import HomeWelcome from './components/HomeWelcome.vue'
import QuickEntryCard from './components/QuickEntryCard.vue'
import WorkspaceTips from './components/WorkspaceTips.vue'
import {
  quickEntries,
  workspaceTips,
  type HomeEntry,
  type WorkspaceTip
} from './data/home-content'
import './styles/home.css'

// 一个「首页概览」图元：把宿主首页的欢迎卡、快捷入口和提示区拆成可复用子组件。
// 画布通过 componentProps 覆盖这些输入；预览面板的 JSON 参数复用同一套字段。
const props = withDefaults(
  defineProps<{
    title?: string
    subtitle?: string
    label?: string
    onlinePoints?: number
    entries?: HomeEntry[]
    tips?: WorkspaceTip[]
  }>(),
  {
    title: '欢迎回来',
    subtitle: '水质处理数字孪生平台 · 全链路运行正常',
    label: '示例水厂'
  }
)

const emit = defineEmits<{ open: [path: string] }>()

const station = computed(() => props.label.trim() || '示例水厂')
const onlinePoints = computed(() =>
  typeof props.onlinePoints === 'number' && Number.isFinite(props.onlinePoints)
    ? Math.max(0, Math.round(props.onlinePoints))
    : undefined
)
const renderEntries = computed(() =>
  props.entries?.length ? props.entries : quickEntries
)
const renderTips = computed(() => (props.tips?.length ? props.tips : workspaceTips))

function open(path: string) {
  emit('open', path)
}
</script>

<template>
  <div class="home-symbol" data-symbol="home-overview">
    <HomeWelcome
      :title="title"
      :subtitle="subtitle"
      :station="station"
      :online-points="onlinePoints"
    />
    <section class="home-symbol__entries" aria-label="快捷入口">
      <QuickEntryCard
        v-for="entry in renderEntries"
        :key="entry.path"
        :entry="entry"
        @open="open"
      />
    </section>
    <WorkspaceTips :tips="renderTips" />
  </div>
</template>
