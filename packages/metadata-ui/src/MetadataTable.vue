<script setup lang="ts">
import { ElTable, ElTableColumn } from 'element-plus'
import type { MetadataColumn } from './types'

defineProps<{ columns: MetadataColumn[]; rows: Record<string, unknown>[] }>()
</script>

<template>
  <ElTable :data="rows">
    <slot name="before" />
    <ElTableColumn
      v-for="column in columns"
      :key="column.name"
      :prop="column.name"
      :label="column.label"
      :width="column.width"
      min-width="120"
      show-overflow-tooltip
    >
      <template #default="scope">
        <slot
          :name="`cell-${column.name}`"
          :row="scope.row"
          :column="column"
          :value="scope.row[column.name]"
        >
          {{
            column.options?.find(
              (option) => option.value === scope.row[column.name]
            )?.label ?? scope.row[column.name]
          }}
        </slot>
      </template>
    </ElTableColumn>
    <slot />
  </ElTable>
</template>
