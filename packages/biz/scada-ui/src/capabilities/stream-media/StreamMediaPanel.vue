<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  PTZ_ACTIONS,
  VIDEO_COMPONENTS,
  buildStream,
  componentCapabilities,
  createStreamSession,
  listProtocols
} from './stream-media.mjs'

const { t } = useI18n()

const protocols = listProtocols()
const component = ref('HIKVISION')
const protocol = ref('RTSP')
const cameraId = ref('CAM01')
const streamError = ref('')

const capabilities = computed(() => componentCapabilities(component.value).capabilities)

// 会话：绘制即用的视频墙。用 ref 持有稳定会话，切换组件/协议时重建。
const active = ref(createStreamSession({ id: 'HIKVISION:CAM01', component: 'HIKVISION' }))
const log = ref<string[]>([])
const status = ref(active.value.status())

function rebuild() {
  streamError.value = ''
  try {
    const built = buildStream({ component: component.value, protocol: protocol.value, cameraId: cameraId.value })
    active.value = createStreamSession(built)
    status.value = active.value.status()
    log.value.unshift(`${t('scada.streamBuilt')} ${built.id} · ${built.protocol}`)
  } catch (cause) {
    streamError.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function action(label: string, fn: () => unknown) {
  try {
    const result = fn()
    log.value.unshift(`${label} → ${JSON.stringify(result)}`)
  } catch (cause) {
    log.value.unshift(`${label}：${cause instanceof Error ? cause.message : String(cause)}`)
  }
  status.value = active.value.status()
}

function ptz(value: string) {
  action(`${t('scada.streamPtz')} ${value}`, () => active.value.ptzControl(value))
}

function split(rows: number, columns: number, index: number) {
  action(`${t('scada.streamSplit')} ${rows}x${columns}@${index}`, () => active.value.split(rows, columns, index))
}
</script>

<template>
  <div class="stream-media">
    <div class="panel">
      <div class="panel-head">{{ t('scada.streamProtocols') }}</div>
      <el-table :data="protocols" size="small">
        <el-table-column prop="label" :label="t('scada.serviceName')" width="130" />
        <el-table-column prop="transport" :label="t('scada.streamTransport')" width="90" />
        <el-table-column prop="latency" :label="t('scada.streamLatency')" width="100" />
        <el-table-column prop="note" :label="t('scada.streamNote')" />
      </el-table>
      <div class="subhead">{{ t('scada.streamComponents') }}</div>
      <el-table :data="VIDEO_COMPONENTS" size="small">
        <el-table-column prop="label" :label="t('scada.serviceName')" width="140" />
        <el-table-column :label="t('scada.streamProtocols2')">
          <template #default="{ row }">{{ row.protocols.join('、') }}</template>
        </el-table-column>
        <el-table-column :label="t('scada.streamCapabilities')">
          <template #default="{ row }">{{ row.capabilities.join('、') }}</template>
        </el-table-column>
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.streamSession') }}</div>
      <div class="field"><span>{{ t('scada.streamComponent') }}</span>
        <el-select v-model="component" size="small" @change="rebuild"><el-option v-for="item in VIDEO_COMPONENTS" :key="item.code" :value="item.code" :label="item.label" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.streamProtocol') }}</span>
        <el-select v-model="protocol" size="small" @change="rebuild"><el-option v-for="item in protocols" :key="item.code" :value="item.code" :label="item.label" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.streamCamera') }}</span><el-input v-model="cameraId" size="small" class="mono" @change="rebuild" /></div>
      <el-alert v-if="streamError" :title="streamError" type="error" :closable="false" show-icon />
      <div class="row">
        <el-button size="small" type="primary" @click="action(t('scada.streamPlay'), () => active.play())">{{ t('scada.streamPlay') }}</el-button>
        <el-button size="small" @click="action(t('scada.streamPause'), () => active.pause())">{{ t('scada.streamPause') }}</el-button>
        <el-button size="small" @click="action(t('scada.streamResume'), () => active.resume())">{{ t('scada.streamResume') }}</el-button>
        <el-button size="small" @click="action(t('scada.streamStop'), () => active.stop())">{{ t('scada.streamStop') }}</el-button>
      </div>
      <div class="subhead">{{ t('scada.streamSplit') }}</div>
      <div class="row">
        <el-button size="small" @click="split(1, 1, 0)">1×1</el-button>
        <el-button size="small" @click="split(2, 2, 0)">2×2</el-button>
        <el-button size="small" @click="split(3, 3, 4)">3×3</el-button>
      </div>
      <div class="subhead">{{ t('scada.streamPtz') }}</div>
      <div class="row">
        <el-button v-for="value in PTZ_ACTIONS" :key="value" size="small" :disabled="!capabilities.includes('PTZ')" @click="ptz(value)">{{ value }}</el-button>
      </div>
      <div class="row">
        <el-button size="small" :disabled="!capabilities.includes('SNAPSHOT')" @click="action(t('scada.streamSnapshot'), () => active.snapshot())">{{ t('scada.streamSnapshot') }}</el-button>
        <el-button size="small" :disabled="!capabilities.includes('RECORD')" @click="action(t('scada.streamRecord'), () => active.record(true))">{{ t('scada.streamRecord') }}</el-button>
        <el-button size="small" :disabled="!capabilities.includes('RECORD')" @click="action(t('scada.streamRecordStop'), () => active.record(false))">{{ t('scada.streamRecordStop') }}</el-button>
        <el-button size="small" :disabled="!capabilities.includes('TALKBACK')" @click="action(t('scada.streamTalkback'), () => active.talkback(true))">{{ t('scada.streamTalkback') }}</el-button>
      </div>
      <div class="stat">
        <span>{{ t('scada.streamState') }}：<b>{{ status.state }}</b></span>
        <span>{{ t('scada.streamLayout') }}：{{ status.layout.rows }}×{{ status.layout.columns }}@{{ status.layout.index }}</span>
        <span>PTZ：{{ status.ptz ?? '—' }}</span>
        <span>{{ t('scada.streamSnapshot') }}：{{ status.snapshots }}</span>
        <span>{{ t('scada.streamRecord') }}：{{ status.recordings.length }}</span>
      </div>
      <div class="list mono">
        <div v-for="(item, index) in log" :key="index">{{ item }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stream-media {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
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
.subhead {
  margin: 12px 0 6px;
  font-weight: 500;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 84px;
  color: var(--el-text-color-secondary);
}
.row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.stat {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-top: 8px;
}
.list {
  max-height: 160px;
  overflow: auto;
  font-size: 12px;
  margin-top: 8px;
}
.mono {
  font-family: monospace;
}
</style>
