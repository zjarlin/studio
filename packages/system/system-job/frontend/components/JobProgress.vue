<script setup lang="ts">
/**
 * 全局任务进度条：状态、阶段、日志、耗时与取消。
 *
 * 只消费 `JobSnapshot`，不自己轮询；宿主/插件把最新快照传进来即可。
 * 文案通过 `labels` 覆盖，默认中文。
 */
import { UiButton, UiProgress, UiTag } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import type { JobSnapshot } from '../../shared/contract.ts'
import type { JobProgressLabels } from './job-progress-types.ts'

const props = withDefaults(defineProps<{
  job: JobSnapshot | null
  compact?: boolean
  labels?: Partial<JobProgressLabels>
}>(), {
  compact: false,
  labels: () => ({})
})

const emit = defineEmits<{ cancel: [] }>()

const defaults: JobProgressLabels = {
  queued: '排队中',
  running: '执行中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
  waiting: '等待执行',
  elapsed: '耗时',
  logs: '日志',
  noLogs: '暂无日志',
  stages: '阶段',
  cancel: '取消任务',
  empty: '暂无任务',
  stagePending: '待执行',
  stageRunning: '执行中',
  stageSucceeded: '完成',
  stageFailed: '失败',
  stageSkipped: '跳过'
}

const text = computed(() => ({ ...defaults, ...props.labels }))

const statusLabel = computed(() => {
  const status = props.job?.status
  if (!status) return text.value.empty
  return text.value[status]
})

const statusType = computed(() => {
  switch (props.job?.status) {
    case 'succeeded': return 'success'
    case 'failed': return 'exception'
    case 'cancelled': return 'warning'
    default: return undefined
  }
})

const tagType = computed(() => {
  switch (props.job?.status) {
    case 'succeeded': return 'success'
    case 'failed': return 'danger'
    case 'cancelled': return 'warning'
    case 'running': return 'primary'
    default: return 'info'
  }
})

const elapsed = computed(() => {
  const job = props.job
  if (!job?.startedAt) return ''
  const end = job.finishedAt ?? Date.now()
  const seconds = Math.max(0, Math.round((end - job.startedAt) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m ${seconds % 60}s`
})

const canCancel = computed(() => props.job?.status === 'queued' || props.job?.status === 'running')

function stageStatus(status: string): string {
  return text.value[`stage${status.charAt(0).toUpperCase()}${status.slice(1)}` as keyof JobProgressLabels] ?? status
}
</script>

<template>
  <div class="job-progress" :class="{ 'job-progress--compact': compact }">
    <template v-if="job">
      <div class="job-progress__head">
        <div class="job-progress__title">
          <span>{{ job.title }}</span>
          <UiTag size="small" :type="tagType">{{ statusLabel }}</UiTag>
        </div>
        <div class="job-progress__meta">
          <span v-if="elapsed">{{ text.elapsed }} {{ elapsed }}</span>
          <span v-if="job.message">{{ job.message }}</span>
          <UiButton v-if="canCancel" size="small" text type="danger" @click="emit('cancel')">
            {{ text.cancel }}
          </UiButton>
        </div>
      </div>

      <UiProgress :percentage="job.percent" :status="statusType" :stroke-width="compact ? 8 : 12" />

      <div v-if="!compact && job.stages.length" class="job-progress__stages">
        <div class="job-progress__label">{{ text.stages }}</div>
        <ol>
          <li v-for="stage in job.stages" :key="stage.key" :data-status="stage.status">
            <span class="job-progress__stage-title">{{ stage.title }}</span>
            <span class="job-progress__stage-status">{{ stageStatus(stage.status) }}</span>
            <span v-if="stage.message" class="job-progress__stage-message">{{ stage.message }}</span>
          </li>
        </ol>
      </div>

      <details v-if="!compact" class="job-progress__logs">
        <summary>{{ text.logs }} ({{ job.logs.length }})</summary>
        <p v-if="!job.logs.length" class="job-progress__empty">{{ text.noLogs }}</p>
        <ul v-else>
          <li v-for="(entry, index) in job.logs" :key="index" :data-level="entry.level">
            <time>{{ new Date(entry.at).toLocaleTimeString() }}</time>
            <span>{{ entry.message }}</span>
          </li>
        </ul>
      </details>
    </template>
    <p v-else class="job-progress__empty">{{ text.empty }}</p>
  </div>
</template>

<style scoped>
.job-progress {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--el-bg-color);
}

.job-progress--compact {
  gap: 6px;
  padding: 8px 10px;
}

.job-progress__head {
  display: grid;
  gap: 4px;
}

.job-progress__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
}

.job-progress__meta {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.job-progress__stages ol {
  display: grid;
  gap: 4px;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}

.job-progress__stages li {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 12px;
}

.job-progress__stages li::before {
  content: '○';
  color: var(--el-text-color-placeholder);
}

.job-progress__stages li[data-status='running']::before {
  content: '◐';
  color: var(--el-color-primary);
}

.job-progress__stages li[data-status='succeeded']::before {
  content: '●';
  color: var(--el-color-success);
}

.job-progress__stages li[data-status='failed']::before {
  content: '✕';
  color: var(--el-color-danger);
}

.job-progress__stages li[data-status='skipped']::before {
  content: '–';
}

.job-progress__stage-title {
  min-width: 72px;
}

.job-progress__stage-status {
  color: var(--el-text-color-secondary);
}

.job-progress__stage-message {
  color: var(--el-text-color-regular);
}

.job-progress__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-regular);
}

.job-progress__logs summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.job-progress__logs ul {
  max-height: 180px;
  overflow: auto;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
}

.job-progress__logs li {
  display: flex;
  gap: 8px;
  padding: 2px 0;
}

.job-progress__logs li[data-level='warn'] {
  color: var(--el-color-warning);
}

.job-progress__logs li[data-level='error'] {
  color: var(--el-color-danger);
}

.job-progress__logs time {
  color: var(--el-text-color-placeholder);
}

.job-progress__empty {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
