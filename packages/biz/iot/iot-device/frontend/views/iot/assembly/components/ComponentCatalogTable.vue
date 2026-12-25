<!--
  组件库勾选表：勾上就是装配（或成套清单）里的一台，数量列决定同型号装几个。

  三条入口做的是同一件事，缺一条就会让人以为「加不了 / 删不了」：
    - 行首勾选框：勾选 = 装 1 台，取消 = 整套移除；
    - 未装配行的「加入清单」按钮：一眼能看见的添加动作；
    - 已装配行的「移除」按钮：不必猜「取消勾选」是不是唯一删法。

  数量列的下限是 0：减到 0 与「移除」走同一条确认判据
  （`ComponentAssembly.confirmBoundRemoval` → `confirmDoomed`），
  只是把「删不掉」变成了「看得见的删」。同页的装配明细行内删除也走这条判据。
-->
<template>
  <UiTable
    v-loading="loading"
    :data="entries"
    row-key="id"
    class="catalog"
    :row-class-name="rowClass"
    :empty-text="emptyText"
  >
    <UiTableColumn :label="t('iotSetup.includeInAssembly')" width="72" align="center">
      <template #default="{ row }">
        <UiCheckbox
          :model-value="countOf(row.id) > 0"
          :aria-label="`${title} · ${row.title} · ${t('iotSetup.includeInAssembly')}`"
          @change="(checked: string | number | boolean) => emit('select', row, Boolean(checked))"
        />
      </template>
    </UiTableColumn>

    <UiTableColumn :label="t('iotSetup.component')" min-width="240">
      <template #default="{ row }">
        <div class="component-cell">
          <div class="title-line">
            <strong class="title">{{ row.title }}</strong>
            <UiTag v-if="countOf(row.id) > 0" size="small" type="success" effect="light" round>
              {{ unitLabel }} {{ countOf(row.id) }}
            </UiTag>
          </div>
          <div class="key">{{ row.key }}</div>
          <div v-if="boundOf(row.id) > 0" class="bound">
            {{ t('iotSetup.bound') }} {{ boundOf(row.id) }}
            <template v-if="countOf(row.id) > boundOf(row.id)">
              ·
              {{
                t('iotSetup.pendingAccess', {
                  count: countOf(row.id) - boundOf(row.id)
                })
              }}
            </template>
          </div>
        </div>
      </template>
    </UiTableColumn>

    <UiTableColumn :label="t('iotAssembly.protocol')" min-width="150">
      <template #default="{ row }">
        <UiTag size="small" effect="plain" type="info">{{ protocolTitle(row) }}</UiTag>
      </template>
    </UiTableColumn>

    <UiTableColumn :label="t('iotSetup.model')" min-width="170">
      <template #default="{ row }">
        <span class="model">{{ modelTitle(row.modelId) }}</span>
      </template>
    </UiTableColumn>

    <!-- 组件的属性数量来自它绑定的物模型；`protocol.properties` 现在恒为空，不能再拿它计数。 -->
    <UiTableColumn :label="t('iotSetup.mapping')" width="88" align="right">
      <template #default="{ row }">
        <span class="count">{{ propertyCount(row) }}</span>
      </template>
    </UiTableColumn>

    <!-- 数量就是「三色灯×1、电表×6」里的 N；未勾选的行不显示数量，勾选即装 1 台。 -->
    <UiTableColumn :label="t('iotSetup.quantity')" width="150" align="center">
      <template #default="{ row }">
        <UiInputNumber
          v-if="countOf(row.id) > 0"
          :model-value="countOf(row.id)"
          :min="0"
          :max="100"
          size="small"
          controls-position="right"
          class="quantity"
          :aria-label="`${row.title} · ${t('iotSetup.quantity')}`"
          @update:model-value="(value: number | null | undefined) => changeCount(row, value)"
        />
        <UiButton
          v-else
          link
          type="primary"
          size="small"
          :icon="'ep:plus'"
          class="add"
          @click="emit('select', row, true)"
        >
          {{ t('iotSetup.addToAssembly') }}
        </UiButton>
      </template>
    </UiTableColumn>

    <UiTableColumn :label="t('iotAssembly.operation')" width="120" align="right">
      <template #default="{ row }">
        <UiButton
          v-if="countOf(row.id) > 0"
          link
          type="danger"
          size="small"
          class="remove"
          @click="emit('remove', row)"
        >
          {{ t('iotSetup.removeFromAssembly') }}
        </UiButton>
        <span v-else class="muted">—</span>
      </template>
    </UiTableColumn>
  </UiTable>
</template>
<script setup lang="ts">
import { UiTable, UiTableColumn, UiCheckbox, UiTag, UiInputNumber, UiButton } from '@zjarlin/ui-overlay'
import { useI18n } from 'vue-i18n'
import type { ComponentDefinition } from '../shared/types'

const props = defineProps<{
  /** 页面标题（成套清单 / 装配）：用于勾选框的可读标签。 */
  title: string
  /** 计数标签前缀：产品是「已选 N」，设备是「已装配 N」。 */
  unitLabel: string
  entries: ComponentDefinition[]
  /** 已装配数量，按组件库 id 计数；0 表示未选。 */
  countOf: (id: string) => number
  /** 已绑定现场连接的实例数（同一组件下）。 */
  boundOf: (id: string) => number
  /** 协议与物模型的展示名由宿主解析，组件只负责渲染。 */
  protocolTitle: (entry: ComponentDefinition) => string
  modelTitle: (id: string) => string
  /** 物模型里的属性条数；读不到文档时回退到空。 */
  propertyCount: (entry: ComponentDefinition) => number
  loading?: boolean
  emptyText: string
}>()
const emit = defineEmits<{
  select: [entry: ComponentDefinition, checked: boolean]
  count: [entry: ComponentDefinition, count: number]
  remove: [entry: ComponentDefinition]
}>()
const { t } = useI18n()

/**
 * 数量输入框的**唯一**出口。
 *
 * `el-input-number` 在清空输入时会发 `null`，直接透传等于「清一下输入框就删整组实例」；
 * 这里把它当成「没改」丢掉。真正的 0 只来自用户按减号，语义明确。
 */
function changeCount(row: ComponentDefinition, value: number | null | undefined) {
  if (value === null || value === undefined) return
  emit('count', row, Number(value))
}

/** 已装配行加一条左边线：扫一眼就知道清单里现在有哪几种。 */
function rowClass({ row }: { row: ComponentDefinition }) {
  return props.countOf(row.id) > 0 ? 'is-assembled' : ''
}
</script>
<style scoped>
.catalog {
  --el-table-header-bg-color: var(--el-fill-color-lighter);
  --el-table-header-text-color: var(--el-text-color-regular);
  --el-table-row-hover-bg-color: var(--el-color-primary-light-9);
  border-radius: 12px;
  overflow: hidden;
}

.component-cell {
  display: grid;
  gap: 2px;
  padding: 2px 0;
}

.title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
}

.bound {
  font-size: 12px;
  color: var(--el-color-warning);
}

.model {
  color: var(--el-text-color-regular);
}

.count {
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-regular);
}

.quantity {
  width: 108px;
}

.add,
.remove {
  white-space: nowrap;
}

.muted {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

:deep(.el-table__row.is-assembled td:first-child) {
  box-shadow: inset 3px 0 0 var(--el-color-primary);
}

:deep(.el-table__header th) {
  font-weight: 600;
}
</style>
