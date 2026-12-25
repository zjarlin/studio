<!-- 属性网格「枚举」列：从同行字典多选取值；未绑定字典时仍可自由输入，兼容既有逗号分隔写法。 -->
<template>
  <UiSelect
    v-model="values"
    class="enum-cell"
    size="small"
    multiple
    filterable
    collapse-tags
    collapse-tags-tooltip
    allow-create
    default-first-option
    :placeholder="options.length ? '从字典选择取值' : '选择或输入枚举值'"
    @change="onChange"
  >
    <UiOption
      v-for="option in options"
      :key="option.value"
      :label="option.label"
      :value="option.value"
    />
  </UiSelect>
</template>

<script setup lang="ts">
import { UiSelect, UiOption } from '@zjarlin/ui-overlay'
import { computed, ref } from 'vue'
import type { ICellRendererParams } from 'ag-grid-community'
import { useDictStore } from '@zjarlin/system-dict-ui/dict'
import type { ThingPropertyRow, ThingSelectOption } from './thingModelDocument'

const props = defineProps<{ params: ICellRendererParams }>()
const dictStore = useDictStore()

/** 兼容既有逗号分隔文本：保留原始取值逐项拆分，回写时格式稳定。 */
const splitEnumText = (text: unknown): string[] =>
  typeof text === 'string'
    ? text
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    : []

const values = ref<string[]>(splitEnumText(props.params.value))

const options = computed<ThingSelectOption[]>(() => {
  const dictType = (props.params.data as ThingPropertyRow | undefined)?.dictType
  if (!dictType) return []
  const entries = (dictStore.getDictMap?.[dictType] || []) as { label?: unknown; value?: unknown }[]
  return entries.map((entry) => ({
    label: String(entry.label ?? entry.value ?? ''),
    value: String(entry.value ?? '')
  }))
})

function onChange(next: string[]) {
  const row = props.params.data as ThingPropertyRow | undefined
  if (!row) return
  row.enumText = next.join(', ')
  props.params.context?.onInlineChange?.()
}
</script>

<style scoped>
.enum-cell {
  width: 100%;
}
</style>
