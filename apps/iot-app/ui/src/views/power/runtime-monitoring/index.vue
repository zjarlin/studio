<template>
  <main class="power-screen monitoring-screen">
    <PowerHeader active="monitoring" />
    <section class="monitoring-content">
      <header class="monitoring-heading">
        <div>
          <h1>实时工艺监测</h1>
          <p>基于加热支路电流的设备状态与开启建议</p>
        </div>
        <div class="heading-actions">
          <span class="availability" :class="{ 'is-ready': snapshot?.snapshotStatus === 'FRESH' }">
            <i></i>{{ snapshot?.snapshotStatus === 'FRESH' ? '数据正常' : '数据不可用' }}
          </span>
          <button class="refresh-button" type="button" :disabled="loading" @click="loadSnapshot">
            <span aria-hidden="true">↻</span>{{ loading ? '刷新中' : '刷新' }}
          </button>
        </div>
      </header>

      <div class="notice-bar notice-bar--info">
        <span class="notice-icon" aria-hidden="true">i</span>
        <span>{{ snapshot?.inferenceNotice || '仅基于加热支路电流，阶段和时长均为电气推断；无温度采集。' }}</span>
        <span class="source-tag">数据源：{{ snapshot?.currentSource || '加热支路电流' }}</span>
      </div>
      <div v-if="errorMessage" class="notice-bar notice-bar--error">{{ errorMessage }}</div>

      <section class="summary-bar">
        <div>
          <span>最近评估</span>
          <strong>{{ evaluatedAt }}</strong>
        </div>
        <div>
          <span>启用规则</span>
          <strong>{{ snapshot?.activeRulePlans.length || 0 }} 个</strong>
        </div>
        <div>
          <span>刷新周期</span>
          <strong>{{ snapshot?.refreshIntervalSeconds || 30 }} 秒</strong>
        </div>
        <div class="summary-wide">
          <span>建议范围</span>
          <strong>仅当前可开启设备，不下发指令</strong>
        </div>
      </section>

      <section class="monitoring-columns">
        <MonitoringColumn title="运行中" hint="工艺尚未确认结束" tone="running" :devices="snapshot?.runningDevices || []" empty="当前没有正在运行的设备" />
        <MonitoringColumn title="当前可开启" hint="当前规则和容量均满足" tone="startable" :devices="snapshot?.startableDevices || []" empty="暂无满足实时条件的设备" />
        <MonitoringColumn title="暂不可开启" hint="存在实时阻断原因" tone="blocked" :devices="snapshot?.blockedDevices || []" empty="当前没有阻断设备" />
      </section>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import PowerHeader from '../components/PowerHeader.vue'
import MonitoringColumn from './MonitoringColumn.vue'
import { getRuntimeSnapshot, type MonitoringSnapshot } from '@/api/power'

const snapshot = ref<MonitoringSnapshot | null>(null)
const loading = ref(false)
const errorMessage = ref('')
let refreshTimer: number | undefined

const evaluatedAt = computed(() => {
  if (!snapshot.value?.evaluatedAt) return '—'
  return new Date(snapshot.value.evaluatedAt).toLocaleTimeString('zh-CN', { hour12: false })
})

const loadSnapshot = async () => {
  loading.value = true
  try {
    snapshot.value = await getRuntimeSnapshot()
    errorMessage.value = ''
  } catch (error) {
    errorMessage.value = `${error instanceof Error ? error.message : 'UnexpectedRollbackException: Transaction rolled back because it has been marked as rollback-only'}。暂时无法获取监测快照。`
    snapshot.value = null
  } finally {
    loading.value = false
    window.clearTimeout(refreshTimer)
    refreshTimer = window.setTimeout(loadSnapshot, (snapshot.value?.refreshIntervalSeconds || 30) * 1000)
  }
}

onMounted(loadSnapshot)
onBeforeUnmount(() => window.clearTimeout(refreshTimer))
</script>

<style scoped>
.power-screen {
  width: 100%;
  min-height: 100vh;
  color: #dceeff;
  background: #03143c url('@/assets/imgs/monitoring/homeBJ.png') center / cover fixed no-repeat;
  font-family: 'Microsoft YaHei', sans-serif;
}

.monitoring-content {
  display: flex;
  min-height: calc(100vh - 92px);
  flex-direction: column;
  gap: 16px;
  padding: 34px 38px 28px;
  box-sizing: border-box;
}

.monitoring-heading {
  display: flex;
  min-height: 60px;
  align-items: flex-start;
  justify-content: space-between;
}

.monitoring-heading h1 {
  margin: 0;
  color: #eef7ff;
  font-size: 25px;
  font-weight: 600;
  letter-spacing: 1px;
}

.monitoring-heading p {
  margin: 7px 0 0;
  color: #75b6ed;
  font-size: 15px;
}

.heading-actions {
  display: flex;
  align-items: center;
  gap: 18px;
  padding-top: 8px;
}

.availability {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: #98b7d4;
  font-size: 14px;
}

.availability i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #ff9f43;
  box-shadow: 0 0 8px rgba(255, 159, 67, 0.75);
}

.availability.is-ready i {
  background: #2cff99;
  box-shadow: 0 0 8px rgba(44, 255, 153, 0.75);
}

.refresh-button {
  height: 43px;
  padding: 0 18px;
  border: 1px solid #2f9be8;
  border-radius: 5px;
  color: #e3f5ff;
  cursor: pointer;
  background: linear-gradient(180deg, rgba(23, 118, 193, 0.95), rgba(9, 68, 132, 0.9));
  font: inherit;
  font-size: 14px;
}

.refresh-button:hover:not(:disabled) {
  border-color: #7de7ff;
  box-shadow: 0 0 12px rgba(59, 207, 255, 0.35);
}

.refresh-button:disabled {
  cursor: wait;
  opacity: 0.62;
}

.refresh-button span {
  display: inline-block;
  margin-right: 8px;
  font-size: 20px;
  line-height: 0;
  vertical-align: -2px;
}

.notice-bar {
  display: flex;
  min-height: 54px;
  align-items: center;
  gap: 12px;
  padding: 0 16px;
  border: 1px solid;
  border-radius: 5px;
  box-sizing: border-box;
  font-size: 14px;
}

.notice-bar--info {
  border-color: rgba(28, 146, 235, 0.7);
  color: #a5cff1;
  background: rgba(13, 72, 151, 0.68);
}

.notice-bar--error {
  border-color: rgba(201, 102, 57, 0.8);
  color: #e8bb9e;
  background: rgba(74, 32, 39, 0.78);
}

.notice-icon {
  display: inline-grid;
  width: 23px;
  height: 23px;
  flex: none;
  place-items: center;
  border-radius: 50%;
  color: #073b71;
  background: #91d6ff;
  font-size: 16px;
  font-weight: 700;
}

.source-tag {
  margin-left: auto;
  padding: 7px 10px;
  border: 1px solid rgba(255, 183, 86, 0.62);
  border-radius: 3px;
  color: #ffca7e;
  background: rgba(117, 70, 31, 0.44);
  white-space: nowrap;
  font-size: 13px;
}

.summary-bar {
  display: grid;
  min-height: 72px;
  grid-template-columns: 1fr 1fr 1fr 2.2fr;
  align-items: center;
  border: 1px solid rgba(24, 131, 231, 0.7);
  border-radius: 5px;
  background: rgba(4, 40, 111, 0.72);
}

.summary-bar > div {
  display: flex;
  min-height: 48px;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 0 22px;
  border-right: 1px solid rgba(107, 186, 244, 0.22);
}

.summary-bar > div:last-child {
  border-right: 0;
}

.summary-bar span {
  color: #73a9d7;
  font-size: 13px;
}

.summary-bar strong {
  color: #c2e6ff;
  font-size: 18px;
  font-weight: 500;
}

.monitoring-columns {
  display: grid;
  min-height: 540px;
  flex: 1;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
}

@media (max-width: 1100px) {
  .monitoring-content {
    padding: 24px 16px;
  }

  .summary-bar {
    grid-template-columns: repeat(2, 1fr);
  }

  .summary-bar > div:nth-child(2) {
    border-right: 0;
  }

  .summary-wide {
    grid-column: 1 / -1;
    border-top: 1px solid rgba(107, 186, 244, 0.22);
  }

  .monitoring-columns {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 700px) {
  .monitoring-heading {
    flex-direction: column;
    gap: 12px;
  }

  .heading-actions {
    width: 100%;
    justify-content: space-between;
  }

  .notice-bar {
    align-items: flex-start;
    flex-wrap: wrap;
    padding: 12px;
  }

  .source-tag {
    margin-left: 35px;
  }
}
</style>
