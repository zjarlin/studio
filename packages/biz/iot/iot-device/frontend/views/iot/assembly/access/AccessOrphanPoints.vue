<!--
  已经对不上任何实例的遗留点位：只在存在时出现，可折叠查看并移除。
  单独成组件，是因为它和「当前实例的连接 + 点位」没有关系，不该混进接入页主体。
-->
<template>
  <details class="orphans">
    <summary>{{ t('iotAssembly.orphanPoints', { count: points.length }) }}</summary>
    <UiTable :data="points" border size="small">
      <UiTableColumn prop="key" :label="t('iotAssembly.originalKey')" />
      <UiTableColumn :label="t('iotAssembly.operation')" width="110">
        <template #default="{ row }">
          <UiButton link type="danger" @click="emit('remove', row)">
            {{ t('iotAssembly.removeBinding') }}
          </UiButton>
        </template>
      </UiTableColumn>
    </UiTable>
  </details>
</template>
<script setup lang="ts">
import { UiTable, UiTableColumn, UiButton } from '@zjarlin/ui-overlay'
import { useI18n } from 'vue-i18n'
import type { PropertyConfiguration } from '../shared/types'
defineProps<{ points: PropertyConfiguration[] }>()
const emit = defineEmits<{ remove: [point: PropertyConfiguration] }>()
const { t } = useI18n()
</script>
<style scoped>
.orphans {
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 12px;
}
summary {
  cursor: pointer;
  margin-bottom: 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
