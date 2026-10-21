<script setup lang="ts">
import {
  ElButton,
  ElDatePicker,
  ElForm,
  ElFormItem,
  ElInput,
  ElInputNumber,
  ElOption,
  ElSelect
} from 'element-plus'
import type { MetadataField, MetadataValue } from './types'

const props = defineProps<{
  fields: MetadataField[]
  modelValue: Record<string, MetadataValue>
  searchLabel: string
  resetLabel: string
  loading?: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: Record<string, MetadataValue>]
  search: []
  reset: []
}>()
const update = (name: string, value: MetadataValue) => {
  emit('update:modelValue', { ...props.modelValue, [name]: value })
}
</script>

<template>
  <ElForm inline @submit.prevent="emit('search')">
    <ElFormItem v-for="field in fields" :key="field.name" :label="field.label">
      <slot
        :name="`field-${field.name}`"
        :field="field"
        :value="modelValue[field.name]"
        :update="(value: MetadataValue) => update(field.name, value)"
      >
        <ElSelect
          v-if="
            field.options ||
            field.control === 'select' ||
            field.control === 'boolean'
          "
          :model-value="modelValue[field.name] ?? undefined"
          clearable
          @update:model-value="update(field.name, $event)"
        >
          <ElOption
            v-for="option in field.options || []"
            :key="String(option.value)"
            :label="option.label"
            :value="option.value"
          />
        </ElSelect>
        <ElInputNumber
          v-else-if="field.control === 'number'"
          :model-value="modelValue[field.name] as number | undefined"
          @update:model-value="update(field.name, $event)"
        />
        <ElDatePicker
          v-else-if="field.control === 'date' || field.control === 'datetime'"
          :model-value="modelValue[field.name] as string | undefined"
          :type="field.control"
          :value-format="
            field.control === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm:ss'
          "
          @update:model-value="update(field.name, $event)"
        />
        <ElInput
          v-else
          :model-value="modelValue[field.name] as string | undefined"
          clearable
          @update:model-value="update(field.name, $event)"
        />
        <ElInput
          v-if="field.endParameterName"
          :model-value="
            modelValue[field.endParameterName] as string | undefined
          "
          clearable
          @update:model-value="update(field.endParameterName!, $event)"
        />
      </slot>
    </ElFormItem>
    <ElFormItem>
      <ElButton :loading="loading" native-type="submit">{{
        searchLabel
      }}</ElButton>
      <ElButton @click="emit('reset')">{{ resetLabel }}</ElButton>
    </ElFormItem>
  </ElForm>
</template>
