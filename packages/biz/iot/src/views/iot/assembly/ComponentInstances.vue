<!-- 设备装配明细：每个组件实例一行，绑定它自己的现场连接；取消装配由组件表的勾选负责。 -->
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
          <el-select
            :model-value="row.connectionId ?? undefined"
            clearable
            :placeholder="t('iotAssembly.unbound')"
            @update:model-value="emit('bind', row, $event)"
          >
            <el-option
              v-for="item in connections"
              :key="item.id"
              :value="item.id!"
              :label="item.name"
            />
          </el-select>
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
import type { ComponentInstance, ConnectionConfiguration } from './types'
defineProps<{ components: ComponentInstance[]; connections: ConnectionConfiguration[] }>()
const emit = defineEmits<{
  // 新勾选的实例还没有数据库 id，绑定按「组件键.实例键」定位。
  bind: [component: ComponentInstance, connectionId: string | undefined]
  remove: [component: ComponentInstance]
}>()
const { t } = useI18n()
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
.el-select {
  width: 100%;
}
</style>
