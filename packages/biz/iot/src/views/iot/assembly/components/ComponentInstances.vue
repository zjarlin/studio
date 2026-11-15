<!--
  设备装配明细：只看「装了哪几台、各自接没接上」。
  绑定连接的唯一入口在「接入」页（那里同时是点位所在处），这里不再放第二份下拉；
  取消装配由组件表的勾选/数量负责，行内只保留删除某台具体实例。
-->
<template>
  <section class="instances" :aria-label="t('iotSetup.assembly')">
    <div class="heading">
      <strong>{{ t('iotSetup.assemblyDetail') }}</strong>
      <span class="hint">{{ t('iotSetup.assemblyDetailHint') }}</span>
    </div>
    <el-table :data="components" border size="small">
      <el-table-column :label="t('iotSetup.component')" min-width="180">
        <template #default="{ row }">
          <strong>{{ row.title }}</strong>
          <div class="key">{{ row.key }}.{{ row.instanceKey }}</div>
        </template>
      </el-table-column>
      <el-table-column :label="t('iotAssembly.connectionName')" min-width="200">
        <template #default="{ row }">
          <span>{{ connectionName(row.connectionId) }}</span>
          <el-tag v-if="!row.connectionId" size="small" type="warning" effect="plain">
            {{ t('iotAssembly.unbound') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('iotAssembly.operation')" width="80">
        <template #default="{ row }">
          <el-button link type="danger" @click="emit('remove', row)">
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
.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.el-tag {
  margin-left: 8px;
}
</style>
