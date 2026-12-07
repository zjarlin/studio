<!-- 旧装配条目：改造前建立的组件没有组件库 id，不在勾选表里；单独列出来，避免看起来「凭空消失」。 -->
<template>
  <section v-if="entries.length" class="legacy" :aria-label="t('iotSetup.legacyComponents')">
    <el-alert
      :title="t('iotSetup.legacyComponentsHint', { count: entries.length })"
      type="warning"
      :closable="false"
      show-icon
    />
    <el-table :data="entries" border size="small">
      <el-table-column :label="t('iotSetup.component')" min-width="200">
        <template #default="{ row }">
          <strong>{{ row.title }}</strong>
          <div class="key">{{ row.key }}.{{ row.instanceKey }}</div>
        </template>
      </el-table-column>
      <!-- 这里是改造前的协议地址数组，不是物模型属性数。列头按事实写「旧模板点位」，
           免得把 0 条地址读成「组件没有属性」。 -->
      <el-table-column :label="t('iotSetup.legacyTemplatePoints')" width="130" align="right">
        <template #default="{ row }">{{ row.protocol?.properties.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column :label="t('iotAssembly.operation')" width="90">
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
import type { ComponentInstance } from '../shared/types'
defineProps<{ entries: ComponentInstance[] }>()
const emit = defineEmits<{ remove: [component: ComponentInstance] }>()
const { t } = useI18n()
</script>
<style scoped>
.legacy {
  display: grid;
  gap: 8px;
}
.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
