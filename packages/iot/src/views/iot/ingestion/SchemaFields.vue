<template>
  <div class="schema-fields">
    <el-form-item v-for="field in fields" :key="field.key" :label="field.label" :style="{ marginLeft: `${field.depth * 18}px` }">
      <el-tooltip v-if="field.description" :content="field.description" placement="top"><span class="schema-hint">?</span></el-tooltip>
      <el-select v-if="field.schema.enum" :model-value="value(field.key)" clearable :placeholder="field.required ? '必填' : '可选'" @update:model-value="set(field.key, $event)">
        <el-option v-for="option in field.schema.enum" :key="String(option)" :label="String(option)" :value="option" />
      </el-select>
      <el-switch v-else-if="field.schema.type === 'boolean'" :model-value="Boolean(value(field.key))" @update:model-value="set(field.key, $event)" />
      <el-input-number v-else-if="field.schema.type === 'integer' || field.schema.type === 'number'" :model-value="numberValue(field.key)" :precision="field.schema.type === 'integer' ? 0 : undefined" :controls="false" @update:model-value="set(field.key, $event)" />
      <el-input v-else-if="field.schema.type === 'array'" :model-value="arrayText(field.key)" type="textarea" :rows="3" placeholder="JSON 数组" @change="setArray(field.key, $event)" />
      <el-input v-else :model-value="String(value(field.key) ?? '')" :placeholder="field.required ? '必填' : '可选'" @update:model-value="set(field.key, $event)" />
    </el-form-item>
  </div>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import type { JsonSchema } from './types'
import { schemaFields, schemaValue, setSchemaValue, type SchemaValue } from './schema'

const props = defineProps<{ schema: JsonSchema; modelValue: SchemaValue }>()
const emit = defineEmits<{ 'update:modelValue': [value: SchemaValue] }>()
const fields = computed(() => schemaFields(props.schema))
const value = (path: string) => schemaValue(props.modelValue, path)
const numberValue = (path: string) => {
  const current = value(path)
  return current === undefined || current === '' ? undefined : Number(current)
}
const arrayText = (path: string) => {
  const current = value(path)
  return current === undefined ? '[]' : JSON.stringify(current)
}
function set(path: string, value: unknown) {
  const next = structuredClone(props.modelValue)
  setSchemaValue(next, path, value)
  emit('update:modelValue', next)
}
function setArray(path: string, text: string) {
  try {
    const parsed = JSON.parse(text)
    if (!Array.isArray(parsed)) throw new Error()
    set(path, parsed)
  } catch {
    // Keep invalid draft text out of the model until it parses.
  }
}
</script>
<style scoped>
.schema-fields { display: grid; gap: 2px; }.schema-fields :deep(.el-select), .schema-fields :deep(.el-input-number), .schema-fields :deep(.el-input) { width: 100%; }
.schema-hint { display: inline-flex; width: 16px; height: 16px; margin-right: 6px; border-radius: 50%; align-items: center; justify-content: center; color: var(--el-text-color-secondary); background: var(--el-fill-color); font-size: 11px; }
</style>
