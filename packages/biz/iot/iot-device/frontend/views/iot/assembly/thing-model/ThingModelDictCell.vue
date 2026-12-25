<!-- 属性网格「字典」列：引用系统字典类型，为同行枚举列提供候选取值。 -->
<template>
  <UiSelect
    v-model="selected"
    class="dict-cell"
    size="small"
    filterable
    clearable
    placeholder="选择字典"
    @change="onChange"
  >
    <UiOption v-for="type in dictTypes" :key="type" :label="type" :value="type" />
  </UiSelect>
</template>

<script setup lang="ts">
import { UiSelect, UiOption } from '@zjarlin/ui-overlay'
import { computed, ref } from 'vue'
import type { ICellRendererParams } from 'ag-grid-community'
import { useDictStore } from '@zjarlin/system-dict-ui/dict'
import type { ThingPropertyRow } from './thingModelDocument'

const props = defineProps<{ params: ICellRendererParams }>()
const dictStore = useDictStore()
const dictTypes = computed(() => Object.keys(dictStore.getDictMap || {}).sort())
const selected = ref((props.params.data as ThingPropertyRow | undefined)?.dictType ?? '')

function onChange(value: string | undefined) {
  const row = props.params.data as ThingPropertyRow | undefined
  if (!row) return
  row.dictType = value || ''
  // 字典变化会改变同行枚举列的候选取值，强制重建该单元格以套用新的 options。
  props.params.api.refreshCells({
    rowNodes: [props.params.node],
    columns: ['enumText'],
    force: true
  })
  props.params.context?.onInlineChange?.()
}
</script>

<style scoped>
.dict-cell {
  width: 100%;
}
</style>
