<template>
  <UiSelect :disabled="disabled" v-if="schema?.enum" :model-value="selectedIndex" @update:model-value="select"><UiOption v-for="(value, index) in schema.enum" :key="index" :value="index" :label="String(value)" /></UiSelect>
  <UiSwitch :disabled="disabled" v-else-if="schema?.type === 'boolean'" :model-value="Boolean(modelValue)" @update:model-value="$emit('update:modelValue', $event)" />
  <UiInput
    :disabled="disabled"
    v-else-if="(schema?.type === 'number' || schema?.type === 'integer') && numeric?.text"
    v-model="numberDraft"
    placeholder="输入 JSON 数字"
    @change="changeNumber"
    @keyup.enter="changeNumber(numberDraft)"
  />
  <UiInputNumber :disabled="disabled" v-else-if="schema?.type === 'number' || schema?.type === 'integer'" :model-value="Number(modelValue || 0)" :min="schema.minimum" :max="schema.maximum" :step="schema.type === 'integer' ? 1 : 0.1" @update:model-value="$emit('update:modelValue', $event)" />
  <UiInput :disabled="disabled" v-else-if="schema?.type === 'string'" :model-value="String(modelValue ?? '')" @update:model-value="$emit('update:modelValue', $event)" />
  <UiInput
    :disabled="disabled"
    v-else
    v-model="draft"
    placeholder="输入 JSON 值（对象请写完整 {…}），失焦或回车后生效"
    @change="change"
    @keyup.enter="change(draft)"
  />
</template>
<script setup lang="ts">
import { UiSelect, UiOption, UiSwitch, UiInput, UiInputNumber } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { computed, ref, watch } from 'vue'
import { numericTextOf, numericTokenValue } from './valueEditing.ts'
const props = defineProps<{ modelValue: unknown; schema?: Record<string, any>; disabled?: boolean; exactText?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: unknown] }>()
const asText = (value: unknown): string => (value === undefined || value === null ? '' : JSON.stringify(value) ?? '')
/** 安全整数以外的数值按原文编辑；`JSON.rawJSON` 标记不能交给 `Number()`。 */
const numeric = computed(() => numericTextOf(props.modelValue, props.exactText))
/** 文本框自己的草稿：受控 `model-value` 会在输入过程中被父值覆盖。 */
const numberDraft = ref(numeric.value?.value ?? '')
watch(
  () => numeric.value?.value,
  (value) => {
    numberDraft.value = value ?? ''
  }
)
/** 对象 / 未声明类型的 schema 走自由 JSON 输入；本地草稿避免受控 model-value 覆盖输入过程。 */
const draft = ref(asText(props.modelValue))
watch(
  () => props.modelValue,
  (value) => {
    draft.value = asText(value)
  }
)
const selectedIndex = computed(() => {
  const index = props.schema?.enum?.findIndex((value: unknown) => JSON.stringify(value) === JSON.stringify(props.modelValue)) ?? -1
  return index < 0 ? undefined : index
})
function select(index: number) { emit('update:modelValue', props.schema?.enum[index]) }
function change(text: string) {
  if (!text.trim()) {
    emit('update:modelValue', null)
    return
  }
  try {
    emit('update:modelValue', JSON.parse(text))
  } catch {
    useMessage().error('请输入有效的 JSON 值')
  }
}
/**
 * 大整数文本框的回写：把输入当 JSON 数字字面量，而不是先过 `Number()`。
 * 超过安全整数的输入用 `JSON.rawJSON` 标记承载原文，传输层按裸数字写回。
 */
function changeNumber(text: string) {
  const value = numericTokenValue(String(text))
  if (value === undefined) {
    useMessage().error('请输入有效的 JSON 数字')
    return
  }
  emit('update:modelValue', value)
}
</script>
