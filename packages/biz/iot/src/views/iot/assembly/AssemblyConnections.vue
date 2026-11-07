<template>
  <div v-if="config" class="connections-panel">
    <div v-if="!setup.visible.value" class="heading">
      <strong>{{ t('iotAssembly.deviceConnections') }}</strong>
      <div>
        <el-button
          type="primary"
          plain
          :disabled="!context.drivers.value.length"
          @click="setup.open"
          >{{ t('iotAssembly.addConnection') }}</el-button
        >
      </div>
    </div>
    <p v-if="!setup.visible.value && !config.connections.length" class="empty-state">
      {{ t('iotAssembly.connectionEmpty') }}
    </p>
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
    <el-collapse v-else v-model="opened">
      <el-collapse-item
        v-for="(connection, index) in config.connections"
        :key="connection.id"
        :name="connection.id"
      >
        <template #title
          ><strong>{{ connection.name }}</strong
          ><el-tag size="small">{{ connection.protocolCode }}</el-tag
          ><span class="endpoint">{{
            tcpEndpoint(connection.connectionString)?.host
          }}</span></template
        >
        <ConnectionEditor
          v-model="config.connections[index]"
          :drivers="context.drivers.value"
          :protocol-mode="
            config.connectionId === connection.id ||
            config.components.some((item) => item.connectionId === connection.id)
              ? 'fixed'
              : 'selectable'
          "
          @remove="removeConnection(index)"
        />
      </el-collapse-item>
    </el-collapse>
    <details v-show="!setup.visible.value" class="reporting">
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
import { tcpEndpoint, validTcpEndpoint } from './connectionParameters'
import ConnectionEditor from './ConnectionEditor.vue'
import ConnectionWizard from './ConnectionWizard.vue'
import ConnectionVerification from './ConnectionVerification.vue'
import { useConnectionSetup } from './useConnectionSetup'
import ProtocolIngestionPanel from '../ingestion/ProtocolIngestionPanel.vue'
const props = defineProps<{ context: AssemblyContext }>()
const { t } = useI18n()
const setup = useConnectionSetup(props.context)
const config = computed(() => props.context.configuration.value!)
const ingestionRef = ref<{
  dirty: boolean
  validate: () => boolean
  save: () => Promise<boolean>
  load: () => Promise<void>
}>()
const opened = ref<string[]>([])
watch(
  () => config.value,
  (value) => {
    opened.value = value.connections[0]?.id ? [value.connections[0].id] : []
  },
  { immediate: true }
)
function validate() {
  if (setup.visible.value && setup.stage.value === 'configure') {
    ElMessage.error(t('iotAssembly.invalidEndpoint'))
    return false
  }
  const invalid = config.value.connections.find(
    (c) =>
      !c.name.trim() ||
      !c.connectionString.trim() ||
      (['modbus-tcp', 'modbus-strict'].includes(c.protocolCode) &&
        !validTcpEndpoint(c.connectionString))
  )
  if (invalid) {
    opened.value = invalid.id ? [invalid.id] : []
    ElMessage.error(t('iotAssembly.invalidEndpoint'))
    return false
  }
  return ingestionRef.value?.dirty ? ingestionRef.value.validate() : true
}
defineExpose({
  dirty: computed(() => setup.dirty.value || ingestionRef.value?.dirty || false),
  validate,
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
async function removeConnection(index: number) {
  const target = config.value.connections[index]
  try {
    await ElMessageBox.confirm(
      t('iotAssembly.removeConnectionConfirm', { name: target.name }),
      t('iotAssembly.removeConnection')
    )
  } catch {
    return
  }
  if (config.value.connectionId === target.id) config.value.connectionId = null
  config.value.components.forEach((component) => {
    if (component.connectionId === target.id) component.connectionId = null
  })
  config.value.connections.splice(index, 1)
  config.value.properties = config.value.properties.filter((p) => p.connectionId !== target.id)
  config.value.actions = config.value.actions.filter((a) => a.connectionId !== target.id)
  config.value.events = config.value.events.filter((e) => e.connectionId !== target.id)
}
</script>
<style scoped>
.connections-panel {
  display: grid;
  gap: 16px;
}
.heading,
.heading > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.heading :deep(.el-button + .el-button) {
  margin-left: 0;
}
.el-tag,
.endpoint {
  margin-left: 12px;
}
.endpoint,
.empty-state {
  color: var(--el-text-color-secondary);
}
.empty-state {
  margin: 0;
  font-size: 13px;
}
.reporting {
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 12px;
}
summary {
  cursor: pointer;
  margin-bottom: 16px;
}
</style>
