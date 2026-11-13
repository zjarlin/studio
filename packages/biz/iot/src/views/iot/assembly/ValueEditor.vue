<template>
  <el-select :disabled="disabled" v-if="schema?.enum" :model-value="selectedIndex" @update:model-value="select"><el-option v-for="(value, index) in schema.enum" :key="index" :value="index" :label="String(value)" /></el-select>
  <el-switch :disabled="disabled" v-else-if="schema?.type === 'boolean'" :model-value="Boolean(modelValue)" @update:model-value="$emit('update:modelValue', $event)" />
  <el-input-number :disabled="disabled" v-else-if="schema?.type === 'number' || schema?.type === 'integer'" :model-value="Number(modelValue || 0)" :min="schema.minimum" :max="schema.maximum" :step="schema.type === 'integer' ? 1 : 0.1" @update:model-value="$emit('update:modelValue', $event)" />
  <el-input :disabled="disabled" v-else-if="schema?.type === 'string'" :model-value="String(modelValue ?? '')" @update:model-value="$emit('update:modelValue', $event)" />
  <el-input
    :disabled="disabled"
    v-else
    v-model="draft"
    placeholder="输入 JSON 值（对象请写完整 {…}），失焦或回车后生效"
    @change="change"
    @keyup.enter="change(draft)"
  />
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
const props = defineProps<{ modelValue: unknown; schema?: Record<string, any>; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: unknown] }>()
const asText = (value: unknown): string => (value === undefined || value === null ? '' : JSON.stringify(value) ?? '')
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
    ElMessage.error('请输入有效的 JSON 值')
  }
}
</script>
