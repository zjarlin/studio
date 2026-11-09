<!-- 组件库勾选表：勾上就是装配（或成套清单）里的一台，数量列决定同型号装几个。 -->
<template>
  <el-table v-loading="loading" :data="entries" row-key="id" border :empty-text="emptyText">
    <!-- 勾选框直接反映装配事实，不用 el-table 的内置多选：切搜索词时内置选中态会清空，
         那会被误判成「用户取消了装配」。 -->
    <el-table-column width="56" align="center">
      <template #header>
        <span class="sr-only">{{ title }}</span>
      </template>
      <template #default="{ row }">
        <el-checkbox
          :model-value="countOf(row.id) > 0"
          :aria-label="`${title} · ${row.title}`"
          @change="(checked: string | number | boolean) => emit('select', row, Boolean(checked))"
        />
      </template>
    </el-table-column>
    <el-table-column :label="t('iotSetup.component')" min-width="220">
      <template #default="{ row }">
        <strong>{{ row.title }}</strong>
        <div class="key">{{ row.key }}</div>
      </template>
    </el-table-column>
    <el-table-column :label="t('iotAssembly.protocol')" min-width="140">
      <template #default="{ row }">{{ protocolTitle(row) }}</template>
    </el-table-column>
    <el-table-column :label="t('iotSetup.model')" min-width="160">
      <template #default="{ row }">{{ modelTitle(row.modelId) }}</template>
    </el-table-column>
    <el-table-column :label="t('iotSetup.mapping')" width="90" align="right">
      <template #default="{ row }">{{ row.protocol?.properties.length ?? 0 }}</template>
    </el-table-column>
    <!-- 数量就是「三色灯×1、电表×6」里的 N；未勾选的行不显示数量，勾选即装 1 台。 -->
    <el-table-column :label="t('iotSetup.quantity')" width="130" align="center">
      <template #default="{ row }">
        <el-input-number
          v-if="countOf(row.id) > 0"
          :model-value="countOf(row.id)"
          :min="1"
          :max="100"
          controls-position="right"
          :aria-label="`${row.title} · ${t('iotSetup.quantity')}`"
          @update:model-value="emit('count', row, $event ?? 1)"
        />
        <span v-else class="key">—</span>
      </template>
    </el-table-column>
    <!-- 行内常驻「编辑 / 删除」；勾选列负责装不装，两件事不合并。 -->
    <el-table-column :label="t('iotAssembly.operation')" width="140">
      <template #default="{ row }">
        <el-button link type="primary" @click="emit('edit', row)">
          {{ t('iotSetup.edit') }}
        </el-button>
        <el-button link type="danger" @click="emit('remove', row)">
          {{ t('iotSetup.remove') }}
        </el-button>
      </template>
    </el-table-column>
  </el-table>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ComponentDefinition } from './types'
defineProps<{
  /** 页面标题（成套清单 / 装配）：只用于勾选列的可读标签。 */
  title: string
  entries: ComponentDefinition[]
  /** 已装配数量，按组件库 id 计数；0 表示未勾选。 */
  countOf: (id: string) => number
  /** 协议与物模型的展示名由宿主解析，组件只负责渲染。 */
  protocolTitle: (entry: ComponentDefinition) => string
  modelTitle: (id: string) => string
  loading?: boolean
  emptyText: string
}>()
const emit = defineEmits<{
  select: [entry: ComponentDefinition, checked: boolean]
  count: [entry: ComponentDefinition, count: number]
  edit: [entry: ComponentDefinition]
  remove: [entry: ComponentDefinition]
}>()
const { t } = useI18n()
</script>
<style scoped>
.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
