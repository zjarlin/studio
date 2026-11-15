<!-- 一个实例的现场连接：先绑定/新建，再编辑端点参数；点位地址依赖这条连接。 -->
<template>
  <section class="connection-card">
    <div class="heading">
      <strong>{{ t('iotAssembly.instanceConnection') }}</strong>
      <span v-if="connection" class="endpoint">{{ connection.connectionString }}</span>
    </div>
    <template v-if="!connection">
      <p class="hint">{{ t('iotAssembly.bindConnectionHint') }}</p>
      <!-- 绑定只在这里做；新建走唯一的「添加连接」入口（接入页头部）。 -->
      <el-select
        :model-value="undefined"
        :aria-label="t('iotAssembly.bindConnection')"
        :placeholder="t('iotAssembly.bindConnection')"
        :disabled="!candidates.length"
        @update:model-value="emit('bind', $event)"
      >
        <el-option
          v-for="item in candidates"
          :key="item.id"
          :value="item.id!"
          :label="item.name"
        />
      </el-select>
      <el-alert
        v-if="!protocol"
        type="info"
        :closable="false"
        :title="t('iotAssembly.protocolMissing')"
      />
      <el-alert
        v-else-if="!candidates.length"
        type="info"
        :closable="false"
        :title="t('iotAssembly.noReusableConnection')"
      />
    </template>
    <ConnectionEditor
      v-else
      :model-value="connection"
      :drivers="drivers"
      protocol-mode="fixed"
      @update:model-value="emit('update', $event)"
      @remove="emit('remove')"
    />
  </section>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ConnectionConfiguration, DriverDescriptor } from '../shared/types'
import type { ComponentProtocol } from '../shared/types'
import ConnectionEditor from '../connection/ConnectionEditor.vue'

const props = defineProps<{
  connection?: ConnectionConfiguration
  connections: ConnectionConfiguration[]
  drivers: DriverDescriptor[]
  protocol: ComponentProtocol | null
}>()
const emit = defineEmits<{
  bind: [connectionId: string]
  update: [connection: ConnectionConfiguration]
  remove: []
}>()
const { t } = useI18n()
/** 只推荐协议一致的已有连接，避免把点位映射挂到别的驱动上。 */
const candidates = computed(() =>
  props.connections.filter(
    (item) =>
      item.driverId === props.protocol?.driverId &&
      item.protocolCode === props.protocol?.protocolCode
  )
)
</script>
<style scoped>
.connection-card {
  display: grid;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}
.heading {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.heading {
  justify-content: space-between;
}
.endpoint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}
.hint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.connection-card :deep(.el-select) {
  max-width: 420px;
}
</style>
