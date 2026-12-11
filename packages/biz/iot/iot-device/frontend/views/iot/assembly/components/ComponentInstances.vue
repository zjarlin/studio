<!--
  设备装配明细：只看「装了哪几台、各自接没接上」。

  绑定连接的唯一入口在「接入」页（那里同时是点位所在处），这里不再放第二份下拉；
  取消装配由组件表的勾选 / 数量 / 移除负责，行内只保留删除某台具体实例。
-->
<template>
  <section class="instances" :aria-label="t('iotSetup.assembly')">
    <div class="heading">
      <strong>{{ t('iotSetup.assemblyDetail') }}</strong>
      <el-tag size="small" type="info" effect="plain" round>{{ components.length }}</el-tag>
      <span class="hint">{{ t('iotSetup.assemblyDetailHint') }}</span>
    </div>
    <el-table :data="components" class="instance-table" row-key="instanceKey">
      <el-table-column :label="t('iotSetup.component')" min-width="200">
        <template #default="{ row }">
          <strong>{{ row.title }}</strong>
          <div class="key">{{ row.key }}.{{ row.instanceKey }}</div>
        </template>
      </el-table-column>
      <el-table-column :label="t('iotAssembly.instanceConnection')" min-width="220">
        <template #default="{ row }">
          <span v-if="row.connectionId" class="bound-text">{{
            connectionName(row.connectionId)
          }}</span>
          <el-tag v-else size="small" type="warning" effect="light" round>
            {{ t('iotSetup.unboundGoAccess') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('iotAssembly.operation')" width="96" align="right">
        <template #default="{ row }">
          <el-button link type="danger" size="small" @click="emit('remove', row)">
            {{ t('iotSetup.remove') }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>
  </section>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ComponentInstance, ConnectionConfiguration } from '../shared/types'
const props = defineProps<{
  components: ComponentInstance[]
  connections: ConnectionConfiguration[]
}>()
const emit = defineEmits<{ remove: [component: ComponentInstance] }>()
const { t } = useI18n()
/** 已绑连接的实例直接显示连接名；未绑定的留空由 tag 说明去哪绑。 */
function connectionName(id: string | null | undefined) {
  return props.connections.find((item) => item.id === id)?.name ?? ''
}
</script>
<style scoped>
.instances {
  display: grid;
  gap: 8px;
  padding: 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
}
.heading {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}
.hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.instance-table {
  border-radius: 8px;
  overflow: hidden;
}
.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}
.bound-text {
  color: var(--el-text-color-regular);
}
</style>
