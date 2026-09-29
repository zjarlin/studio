<template>
  <main class="power-screen execution-screen">
    <PowerHeader active="execution" />
    <section class="execution-layout">
      <aside class="plan-list panel-frame">
        <div class="panel-title">方案列表</div>
        <label class="plan-search">
          <span class="sr-only">搜索方案</span>
          <input v-model="searchKeyword" type="search" placeholder="请输入" />
          <span aria-hidden="true">⌕</span>
        </label>
        <div class="plan-items">
          <button
            v-for="plan in filteredPlans"
            :key="plan.planId"
            class="plan-item"
            :class="{ 'is-selected': plan.planId === selectedPlanId }"
            type="button"
            @click="selectPlan(plan.planId)"
          >
            <span>{{ plan.planName }}</span>
            <em>{{ plan.planStatusDictText || planStatusLabel(plan.planStatus) }}</em>
          </button>
          <div v-if="filteredPlans.length === 0" class="plan-empty">暂无方案</div>
        </div>
      </aside>

      <section class="execution-content">
        <div class="execution-toolbar">
          <h1>实施进度</h1>
          <div class="toolbar-actions">
            <button
              v-for="action in actions"
              :key="action"
              type="button"
              class="toolbar-button"
              :class="{ 'is-active': activeAction === action }"
              @click="activeAction = action"
            >
              {{ action }}
            </button>
          </div>
        </div>

        <div class="progress-board panel-frame">
          <section class="opening-section">
            <div class="section-heading">需要开启的设备:</div>
            <div class="opening-grid">
              <DeviceTile
                v-for="device in openingDevices"
                :key="device.deviceId"
                :name="device.deviceName"
                :status="device.expectedStatusDictText || expectedStatusLabel(device.expectedStatus)"
                :tone="toneForStatus(device.expectedStatus)"
              />
              <div v-if="openingDevices.length === 0" class="board-empty">暂无需要开启的设备</div>
            </div>
          </section>

          <section class="status-groups">
            <article class="status-group status-group--allowed">
              <h2>允许操作的设备:</h2>
              <div class="group-grid">
                <DeviceTile
                  v-for="device in allowedDevices"
                  :key="device.deviceId"
                  :name="device.deviceName"
                  :status="device.processStatusDictText || processStatusLabel(device.processStatus)"
                  :tone="toneForStatus(device.processStatus)"
                />
                <div v-if="allowedDevices.length === 0" class="board-empty">暂无设备</div>
              </div>
            </article>
            <article class="status-group status-group--limited">
              <h2>限制操作的设备:</h2>
              <div class="group-grid">
                <DeviceTile
                  v-for="device in limitedDevices"
                  :key="device.deviceId"
                  :name="device.deviceName"
                  :status="device.processStatusDictText || processStatusLabel(device.processStatus)"
                  :tone="toneForStatus(device.processStatus)"
                />
                <div v-if="limitedDevices.length === 0" class="board-empty">暂无设备</div>
              </div>
            </article>
            <article class="status-group status-group--forbidden">
              <h2>禁止操作的设备:</h2>
              <div class="group-grid">
                <DeviceTile
                  v-for="device in forbiddenDevices"
                  :key="device.deviceId"
                  :name="device.deviceName"
                  :status="device.processStatusDictText || processStatusLabel(device.processStatus)"
                  tone="close"
                />
                <div v-if="forbiddenDevices.length === 0" class="board-empty">暂无设备</div>
              </div>
            </article>
          </section>
        </div>
      </section>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import PowerHeader from '../components/PowerHeader.vue'
import DeviceTile from '../components/DeviceTile.vue'
import {
  getExecutionProgress,
  listExecutionPlans,
  type ExecutionDevice,
  type ExecutionProgress,
  type PlanListItem
} from '@/api/power'

const actions = ['方案详情', '计划外生产', '线路图', '数据检测']
const activeAction = ref('方案详情')
const searchKeyword = ref('')
const plans = ref<PlanListItem[]>([])
const selectedPlanId = ref<number | null>(null)
const progress = ref<ExecutionProgress | null>(null)

const fallbackPlans: PlanListItem[] = [
  { planId: 1, planName: '20251223 电力调度方案', planStatus: 'CONFIRMED_EXECUTION', planStatusDictText: '已确认' },
  { planId: 2, planName: '20251223 电力调度方案', planStatus: 'ADOPTED', planStatusDictText: '已采纳' }
]

const fallbackProgress: ExecutionProgress = {
  planId: 1,
  planTitle: '2025年12月23日工作计划',
  planStatus: 'CONFIRMED_EXECUTION',
  planStatusDictText: '已确认执行',
  taskStatus: 'RUNNING',
  timeStages: [
    {
      startTime: '2025-12-23T08:00:00',
      endTime: '2025-12-23T20:00:00',
      devices: Array.from({ length: 12 }, (_, index) => ({
        deviceId: index + 1,
        deviceName: `设备${String.fromCharCode(65 + index)}`,
        limitCurrent: 28,
        actualCurrent: index < 4 ? 25 : null,
        outOfPlanFlag: false,
        processStatus: index < 4 ? 'START' : index < 8 ? 'KEEP' : index < 10 ? 'COOL' : 'CLOSE',
        expectedStatus: index < 10 ? 'START' : 'CLOSE',
        actualStatus: index < 4 ? 'START' : 'CLOSE'
      }))
    }
  ]
}

const filteredPlans = computed(() => {
  const keyword = searchKeyword.value.trim().toLowerCase()
  return plans.value.filter((plan) => !keyword || plan.planName.toLowerCase().includes(keyword))
})

const devices = computed<ExecutionDevice[]>(() =>
  progress.value?.timeStages.flatMap((stage) => stage.devices) || []
)

const openingDevices = computed(() => devices.value.filter((device) => device.expectedStatus === 'START'))
const allowedDevices = computed(() => devices.value.filter((device) => ['START', 'KEEP', 'COOL'].includes(device.processStatus)))
const limitedDevices = computed(() => devices.value.filter((device) => device.processStatus === 'KEEP'))
const forbiddenDevices = computed(() => devices.value.filter((device) => device.processStatus === 'CLOSE'))

const selectPlan = async (planId: number) => {
  selectedPlanId.value = planId
  try {
    progress.value = await getExecutionProgress(planId)
  } catch {
    progress.value = fallbackProgress
  }
}

const loadPlans = async () => {
  try {
    plans.value = await listExecutionPlans()
  } catch {
    plans.value = fallbackPlans
  }
  selectedPlanId.value = plans.value[0]?.planId || null
  if (selectedPlanId.value) await selectPlan(selectedPlanId.value)
}

const planStatusLabel = (status: string) => ({ CONFIRMED_EXECUTION: '已确认', ADOPTED: '已采纳' })[status] || status
const expectedStatusLabel = (status: string) => ({ START: '开启', CLOSE: '关闭' })[status] || status
const processStatusLabel = (status: string) => ({ START: '升温', KEEP: '保温', COOL: '降温', CLOSE: '关闭' })[status] || status
const toneForStatus = (status: string) => {
  if (status === 'START') return 'start'
  if (status === 'KEEP') return 'keep'
  if (status === 'COOL') return 'cool'
  return 'close'
}

onMounted(loadPlans)
</script>

<style scoped>
.power-screen {
  width: 100%;
  min-height: 100vh;
  overflow: hidden;
  color: #d9ecff;
  background: #03143c url('@/assets/imgs/monitoring/homeBJ.png') center / cover fixed no-repeat;
  font-family: 'Microsoft YaHei', sans-serif;
}

.execution-layout {
  display: flex;
  height: calc(100vh - 92px);
  min-height: 620px;
  gap: 16px;
  padding: 16px 24px 24px;
  box-sizing: border-box;
}

.panel-frame {
  border: 1px solid rgba(25, 164, 255, 0.72);
  background: linear-gradient(180deg, rgba(5, 33, 98, 0.94), rgba(3, 22, 67, 0.86));
  box-shadow: inset 0 0 24px rgba(0, 107, 221, 0.18), 0 0 14px rgba(0, 95, 202, 0.13);
}

.plan-list {
  width: 246px;
  flex: 0 0 246px;
  overflow: hidden;
}

.panel-title,
.execution-toolbar {
  height: 50px;
  border-bottom: 1px solid rgba(46, 145, 237, 0.44);
  background: rgba(6, 42, 118, 0.82);
}

.panel-title {
  display: flex;
  align-items: center;
  padding: 0 18px;
  color: #d7ebff;
  font-size: 17px;
  font-weight: 600;
}

.plan-search {
  display: flex;
  height: 38px;
  align-items: center;
  margin: 18px 14px 10px;
  padding: 0 12px;
  border: 1px solid #1689f5;
  border-radius: 18px;
  box-sizing: border-box;
  color: #61b5ff;
  background: rgba(1, 24, 74, 0.88);
}

.plan-search input {
  width: 100%;
  border: 0;
  outline: 0;
  color: #dff2ff;
  background: transparent;
  font: inherit;
  font-size: 13px;
}

.plan-search input::placeholder {
  color: rgba(158, 204, 250, 0.62);
}

.plan-items {
  overflow: auto;
}

.plan-item {
  display: flex;
  width: 100%;
  min-height: 50px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 14px 0 16px;
  border: 0;
  border-bottom: 1px solid rgba(51, 126, 213, 0.24);
  color: rgba(210, 234, 255, 0.82);
  text-align: left;
  cursor: pointer;
  background: transparent;
  font: inherit;
  font-size: 13px;
}

.plan-item span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.plan-item em {
  flex: none;
  padding: 3px 6px;
  border-radius: 2px;
  color: rgba(219, 239, 255, 0.72);
  background: rgba(84, 123, 179, 0.52);
  font-size: 11px;
  font-style: normal;
}

.plan-item.is-selected {
  color: #fff;
  background: linear-gradient(90deg, rgba(15, 141, 241, 0.9), rgba(6, 82, 164, 0.6));
  box-shadow: inset 3px 0 #47d7ff;
}

.plan-item.is-selected em {
  color: #b6fff0;
  background: rgba(45, 188, 157, 0.55);
}

.plan-empty,
.board-empty {
  padding: 36px 12px;
  color: rgba(150, 195, 239, 0.58);
  text-align: center;
  font-size: 13px;
}

.execution-content {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 16px;
}

.execution-toolbar {
  display: flex;
  height: 50px;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  box-sizing: border-box;
}

.execution-toolbar h1 {
  margin: 0;
  color: #d8ecff;
  font-size: 17px;
  font-weight: 600;
}

.toolbar-actions {
  display: flex;
  gap: 9px;
}

.toolbar-button {
  height: 34px;
  padding: 0 16px;
  border: 1px solid rgba(107, 207, 255, 0.56);
  border-radius: 4px;
  color: #d9f2ff;
  cursor: pointer;
  background: linear-gradient(180deg, #1596ef, #1269be);
  font: inherit;
  font-size: 13px;
}

.toolbar-button.is-active,
.toolbar-button:hover {
  border-color: #7de7ff;
  background: linear-gradient(180deg, #31c2ff, #1887db);
  box-shadow: 0 0 10px rgba(45, 210, 255, 0.35);
}

.progress-board {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  gap: 20px;
  padding: 22px 18px 18px;
  overflow: auto;
  box-sizing: border-box;
  border-width: 2px;
  background: linear-gradient(180deg, rgba(3, 29, 86, 0.91), rgba(2, 26, 75, 0.65));
}

.opening-section {
  min-height: 234px;
}

.section-heading,
.status-group h2 {
  margin: 0 0 14px;
  color: #3adf8d;
  font-size: 17px;
  font-weight: 600;
}

.opening-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(86px, 1fr));
  gap: 22px 12px;
  align-items: start;
}

.status-groups {
  display: grid;
  min-height: 260px;
  grid-template-columns: 1.08fr 1.08fr 0.9fr;
  gap: 16px;
}

.status-group {
  min-width: 0;
  padding: 17px 14px 12px;
  border: 1px solid rgba(54, 166, 255, 0.8);
  box-sizing: border-box;
  background: rgba(9, 57, 130, 0.24);
}

.status-group--allowed h2 {
  color: #4ab7ff;
}

.status-group--limited h2 {
  color: #49c7ff;
}

.status-group--forbidden {
  border-color: rgba(255, 92, 93, 0.75);
  background: rgba(92, 26, 69, 0.16);
}

.status-group--forbidden h2 {
  color: #ff5d62;
}

.group-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(78px, 1fr));
  gap: 12px 6px;
  align-items: start;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (max-width: 1100px) {
  .execution-layout {
    padding-right: 12px;
    padding-left: 12px;
  }

  .plan-list {
    width: 210px;
    flex-basis: 210px;
  }

  .opening-grid {
    grid-template-columns: repeat(4, minmax(80px, 1fr));
  }

  .status-groups {
    grid-template-columns: 1fr;
  }
}
</style>
