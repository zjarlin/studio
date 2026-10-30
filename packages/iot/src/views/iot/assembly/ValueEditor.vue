<template>
  <el-select :disabled="disabled" v-if="schema?.enum" :model-value="selectedIndex" @update:model-value="select"><el-option v-for="(value, index) in schema.enum" :key="index" :value="index" :label="String(value)" /></el-select>
  <el-switch :disabled="disabled" v-else-if="schema?.type === 'boolean'" :model-value="Boolean(modelValue)" @update:model-value="$emit('update:modelValue', $event)" />
  <el-input-number :disabled="disabled" v-else-if="schema?.type === 'number' || schema?.type === 'integer'" :model-value="Number(modelValue || 0)" :min="schema.minimum" :max="schema.maximum" :step="schema.type === 'integer' ? 1 : 0.1" @update:model-value="$emit('update:modelValue', $event)" />
  <el-input :disabled="disabled" v-else-if="schema?.type === 'string'" :model-value="String(modelValue ?? '')" @update:model-value="$emit('update:modelValue', $event)" />
  <el-input :disabled="disabled" v-else :model-value="JSON.stringify(modelValue) ?? ''" placeholder="JSON 值，例如 12、true 或对象" @change="change" />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { ElMessage } from 'element-plus'
const props = defineProps<{ modelValue: unknown; schema?: Record<string, any>; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: unknown] }>()
const selectedIndex = computed(() => {
  const index = props.schema?.enum?.findIndex((value: unknown) => JSON.stringify(value) === JSON.stringify(props.modelValue)) ?? -1
  return index < 0 ? undefined : index
})
function select(index: number) { emit('update:modelValue', props.schema?.enum[index]) }
function change(text: string) { try { emit('update:modelValue', text ? JSON.parse(text) : null) } catch { ElMessage.error('请输入有效的 JSON 值') } }
</script>
