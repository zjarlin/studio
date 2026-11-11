<!--
  接入：一个实例，一条现场连接，一套点位。
  左侧是本体的组件实例列表，右侧只显示当前实例的连接与点位——
  不再按「连接 / 点位」两个工序拆页签，组件再多也只是多一行实例。
-->
<template>
  <div v-if="config" class="access-panel">
    <div class="heading">
      <p class="intro">{{ t('iotAssembly.accessIntro') }}</p>
      <el-button
        v-if="!setup.visible.value"
        type="primary"
        plain
        :disabled="!context.drivers.value.length || !unboundCount"
        @click="setup.open()"
        >{{ t('iotAssembly.addConnection') }}</el-button
      >
    </div>
    <ConnectionWizard
      v-if="setup.visible.value"
      :slots="setup.slots.value"
      :drivers="context.drivers.value"
      :existing="setup.existing.value"
      :stage="setup.stage.value"
      @configure="setup.configure"
      @cancel="setup.close"
    >
      <template #verification="{ driver, slot }"
        ><ConnectionVerification
          :driver="driver"
          :dirty="context.dirty.value"
          :busy="setup.reading.value"
          :samples="setup.samples.value"
          :error="setup.error.value"
          @read="setup.read(slot)"
      /></template>
    </ConnectionWizard>
    <div v-else class="access-body">
      <AccessInstanceList
        :model-value="activeSlot"
        :slots="slotViews"
        :label="t('iotAssembly.accessIntro')"
        @update:model-value="selectSlot"
      />
      <div class="access-detail">
        <template v-if="current">
          <AccessConnectionCard
            :connection="currentConnection"
            :connections="config.connections"
            :drivers="context.drivers.value"
            :protocol="current.protocol"
            @bind="bindConnection"
            @update="updateConnection"
            @remove="removeConnection"
          />
          <el-alert
            v-if="current.protocol && !currentConnection"
            type="info"
            :closable="false"
            :title="t('iotAssembly.pointsNeedConnection')"
          />
          <template v-else-if="currentConnection">
            <ModbusMappingTable
              v-if="modbus"
              ref="pointsRef"
              :properties="instanceProperties"
              :connections="[currentConnection]"
              :drivers="context.drivers.value"
              :owns="owns"
              :fixed-connection-id="currentConnection.id"
              :model-value="config.properties"
              @update:model-value="config.properties = $event"
            />
            <GenericPoints
              v-else
              :context="context"
              :properties="instanceProperties"
              :connections="[currentConnection]"
              :owns="owns"
              :fixed-connection-id="currentConnection.id"
            />
          </template>
          <p v-else-if="!instanceProperties.length" class="empty">
            {{ t('iotAssembly.instanceEmptyPoints') }}
          </p>
        </template>
        <details v-if="orphans.length" class="orphans">
          <summary>{{ t('iotAssembly.orphanPoints', { count: orphans.length }) }}</summary>
          <el-table :data="orphans" border size="small">
            <el-table-column prop="key" :label="t('iotAssembly.originalKey')" />
            <el-table-column :label="t('iotAssembly.operation')" width="110">
              <template #default="{ row }">
                <el-button link type="danger" @click="removeOrphan(row)">
                  {{ t('iotAssembly.removeBinding') }}
                </el-button>
              </template>
            </el-table-column>
          </el-table>
        </details>
      </div>
    </div>
    <!-- 上报接入（MQTT / HTTP / 厂商网关）与轮询连接共用同一套装配保存，不单独占页签。 -->
    <details v-if="!setup.visible.value" class="reporting">
      <summary>{{ t('iotAssembly.reportingConnections') }}</summary>
      <ProtocolIngestionPanel ref="ingestionRef" :owner="context.owner" />
    </details>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import type { AssemblyContext } from './useAssembly'
import type { ConnectionConfiguration, PropertyConfiguration } from './types'
import AccessInstanceList from './AccessInstanceList.vue'
import AccessConnectionCard from './AccessConnectionCard.vue'
import ConnectionWizard from './ConnectionWizard.vue'
import ConnectionVerification from './ConnectionVerification.vue'
import ModbusMappingTable from './ModbusMappingTable.vue'
import GenericPoints from './GenericPoints.vue'
import ProtocolIngestionPanel from '../ingestion/ProtocolIngestionPanel.vue'
import { useConnectionSetup } from './useConnectionSetup'
import { buildSlots, pointKeysOfConnection, slotScope } from './instanceScope.mjs'
import { invalidConnection } from './connectionValidation.mjs'

const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const config = computed(() => props.context.configuration.value!)
const setup = useConnectionSetup(props.context)
const activeSlot = ref('core')
/** 首次渲染后不再自动切换实例，避免配置途中被抢焦点。 */
const initialized = ref(false)
const pointsRef = ref<{ validate: () => boolean; dirty: boolean }>()
const ingestionRef = ref<{
  dirty: boolean
  validate: () => boolean
  save: () => Promise<boolean>
  load: () => Promise<void>
}>()
const slots = computed(() => buildSlots(config.value))
/** 实例列表带上已绑连接名，一眼看出哪台还没接入。 */
const slotViews = computed(() =>
  slots.value.map((item) => ({
    slot: item.slot,
    title: item.title,
    subtitle: item.subtitle,
    connectionId: item.connectionId,
    connectionName: connectionOf(item.connectionId)?.name
  }))
)
/** 还没有连接的实例数：决定「添加连接」是否可点。 */
const unboundCount = computed(
  () => slots.value.filter((item) => !item.connectionId).length
)
const current = computed(
  () => slots.value.find((item) => item.slot === activeSlot.value) ?? slots.value[0]
)
const owns = computed(() => slotScope(current.value?.prefix ?? '', config.value.components))
/** 当前实例物模型里的属性（键已带实例前缀）。 */
const instanceProperties = computed(() =>
  props.context.affordances.value.filter((item) => item.kind === 'PROPERTY' && owns.value(item.key))
)
const currentConnection = computed(() => connectionOf(current.value?.connectionId))
const modbus = computed(
  () =>
    !!currentConnection.value &&
    currentConnection.value.protocolCode.startsWith('modbus-')
)
/** 前缀已经对不上任何实例的遗留点位：单独列出，交给用户决定是否移除。 */
const orphans = computed(() => {
  const scopes = slots.value.map((item) => slotScope(item.prefix, config.value.components))
  return config.value.properties.filter((point) => !scopes.some((scope) => scope(point.key)))
})

function connectionOf(id: string | null | undefined) {
  return id ? config.value.connections.find((item) => item.id === id) : undefined
}

function selectSlot(slot: string) {
  initialized.value = true
  activeSlot.value = slot
}

/**
 * 首次进入优先落在已接线的实例上：多数人进来就是改端点或地址。
 * 之后只在当前实例被删除（组件被取消装配）时回落，不主动跳转。
 */
watch(
  () => slots.value.map((item) => `${item.slot}:${item.connectionId ?? ''}`).join('|'),
  () => {
    const exists = slots.value.some((item) => item.slot === activeSlot.value)
    if (exists && initialized.value) return
    const bound = slots.value.find((item) => item.connectionId)
    activeSlot.value = (bound ?? slots.value[0]).slot
    initialized.value = true
  },
  { immediate: true }
)

function bindConnection(connectionId: string) {
  const value = config.value
  if (current.value.core) value.connectionId = connectionId
  else {
    const target = value.components.find(
      (item) => `${item.key}.${item.instanceKey}` === current.value.slot
    )
    if (target) target.connectionId = connectionId
  }
}

function updateConnection(next: ConnectionConfiguration) {
  const index = config.value.connections.findIndex((item) => item.id === next.id)
  if (index >= 0) config.value.connections[index] = next
}

function removeConnection() {
  const target = currentConnection.value
  if (!target) return
  removeConnectionById(target)
}

async function removeConnectionById(target: ConnectionConfiguration) {
  const shared = config.value.components.filter((item) => item.connectionId === target.id).length +
    (config.value.connectionId === target.id ? 1 : 0)
  try {
    await ElMessageBox.confirm(
      shared > 1
        ? t('iotAssembly.removeSharedConnectionConfirm', { name: target.name, count: shared })
        : t('iotAssembly.removeConnectionConfirm', { name: target.name }),
      t('iotAssembly.removeConnection')
    )
  } catch {
    return
  }
  if (config.value.connectionId === target.id) config.value.connectionId = null
  config.value.components.forEach((component) => {
    if (component.connectionId === target.id) component.connectionId = null
  })
  const keys = new Set(pointKeysOfConnection(config.value.properties, target.id))
  config.value.properties = config.value.properties.filter((point) => !keys.has(point.key))
  config.value.actions = config.value.actions.filter((action) => action.connectionId !== target.id)
  config.value.events = config.value.events.filter((event) => event.connectionId !== target.id)
  config.value.connections = config.value.connections.filter((item) => item.id !== target.id)
}

function removeOrphan(point: PropertyConfiguration) {
  config.value.properties = config.value.properties.filter((item) => item !== point)
}

defineExpose({
  dirty: computed(
    () => setup.dirty.value || !!pointsRef.value?.dirty || !!ingestionRef.value?.dirty
  ),
  validate: () => {
    if (setup.visible.value && setup.stage.value === 'configure') {
      ElMessage.error(t('iotAssembly.invalidEndpoint'))
      return false
    }
    const invalid = invalidConnection(config.value.connections)
    if (invalid) {
      ElMessage.error(t('iotAssembly.invalidEndpoint'))
      return false
    }
    if (ingestionRef.value?.dirty && !ingestionRef.value.validate()) return false
    return pointsRef.value?.validate() ?? true
  },
  save: async () => {
    if (ingestionRef.value?.dirty && !(await ingestionRef.value.save())) return false
    setup.saved()
    return true
  },
  load: async () => {
    setup.reset()
    await ingestionRef.value?.load()
  }
})
</script>
<style scoped>
.access-panel {
  display: grid;
  gap: 16px;
}
.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.intro {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.access-body {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.access-detail {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.empty {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.orphans,
.reporting {
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 12px;
}
.reporting summary {
  margin-bottom: 16px;
}
summary {
  cursor: pointer;
  margin-bottom: 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
@media (max-width: 900px) {
  .access-body {
    grid-template-columns: 1fr;
  }
}
</style>
