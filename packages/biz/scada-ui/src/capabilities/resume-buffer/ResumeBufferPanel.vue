<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import { createResumeBuffer, mergeResumed } from './resume-buffer.mjs'

const { t } = useI18n()

type Record = { seq: number; sampledAt: string; key: string; value: number; quality: string }

const buffer = createResumeBuffer({ capacity: 50, ackSeq: -1 })
const staged = ref<Record[]>([])
const acknowledged = ref<Record[]>([])
const merged = ref<Record[]>([])
const offline = ref(true)
const error = ref('')
let nextSeq = 0
const baseTime = Date.now()

function stageOne() {
  try {
    error.value = ''
    const seq = nextSeq++
    const at = new Date(baseTime + seq * 1000).toISOString()
    const item = { seq, sampledAt: at, key: 'temp', value: 100 + seq, quality: 'OK' }
    const result = buffer.stage(item)
    if (result.staged) staged.value = buffer.replay()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function recover() {
  offline.value = false
  error.value = ''
}

function confirmLatest() {
  try {
    error.value = ''
    const pending = buffer.replay()
    if (pending.length === 0) return
    const target = pending[pending.length - 1].seq
    buffer.acknowledge(target)
    acknowledged.value = [...acknowledged.value, ...pending]
    staged.value = buffer.replay()
    // 恢复后把已续传的历史与故障后的实时记录合并到同一条时间轴。
    const live = [{ seq: nextSeq, sampledAt: new Date(baseTime + nextSeq * 1000).toISOString(), key: 'temp', value: 999, quality: 'OK' }]
    merged.value = mergeResumed(acknowledged.value, live)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function reset() {
  error.value = ''
  offline.value = true
  window.location.reload()
}

const status = computed(() => buffer.status())
</script>

<template>
  <div class="resume-buffer">
    <div class="panel">
      <div class="panel-head">{{ t('scada.resumeProvider') }}</div>
      <div class="row">
        <el-tag size="small" :type="offline ? 'danger' : 'success'">{{ offline ? t('scada.resumeOffline') : t('scada.resumeOnline') }}</el-tag>
        <el-button size="small" :disabled="!offline" @click="stageOne">{{ t('scada.resumeSample') }}</el-button>
        <el-button size="small" type="primary" :disabled="!offline" @click="recover">{{ t('scada.resumeRecover') }}</el-button>
        <el-button size="small" @click="reset">{{ t('scada.resumeReset') }}</el-button>
      </div>
      <div class="stat">
        <span>{{ t('scada.resumeAckSeq') }}：<b>{{ status.ackSeq }}</b></span>
        <span>{{ t('scada.resumePending') }}：<b>{{ status.pending }}</b></span>
        <span>{{ t('scada.resumeDropped') }}：<b>{{ status.droppedCount }}</b></span>
        <span>{{ t('scada.resumeGap') }}：<b>{{ status.nextGap ?? '—' }}</b></span>
      </div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
      <div class="subhead">{{ t('scada.resumeStaged') }}</div>
      <div class="list mono">
        <div v-for="item in staged" :key="item.seq">#{{ item.seq }} · {{ item.key }}={{ item.value }} · {{ item.sampledAt }}</div>
        <div v-if="staged.length === 0" class="empty">{{ t('scada.resumeEmpty') }}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.resumeConsumer') }}</div>
      <el-button size="small" :disabled="staged.length === 0" @click="confirmLatest">{{ t('scada.resumeConfirm') }}</el-button>
      <div class="subhead">{{ t('scada.resumeMerged') }}</div>
      <div class="list mono">
        <div v-for="item in merged" :key="item.seq">#{{ item.seq }} · {{ item.key }}={{ item.value }}</div>
        <div v-if="merged.length === 0" class="empty">{{ t('scada.resumeEmpty') }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.resume-buffer {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.stat {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
  margin-bottom: 8px;
}
.subhead {
  margin: 10px 0 6px;
  font-weight: 500;
}
.list {
  max-height: 260px;
  overflow: auto;
  font-size: 12px;
}
.empty {
  color: var(--el-text-color-secondary);
}
.mono {
  font-family: monospace;
}
</style>
