<script setup lang="ts">
import FormCreate from '@form-create/element-ui'
import { computed } from 'vue'
import { metadataQueryOption, metadataQueryRules } from './metadata-query'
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
const rules = computed(() => metadataQueryRules(props.fields))
const option = computed(() =>
  metadataQueryOption(props.searchLabel, props.resetLabel, props.loading)
)
const update = (value: Record<string, unknown>) => {
  emit('update:modelValue', value as Record<string, MetadataValue>)
}
</script>

<template>
  <FormCreate
    :model-value="modelValue"
    :rule="rules"
    :option="option"
    @update:model-value="update"
    @submit="emit('search')"
    @reset="emit('reset')"
  >
    <template v-for="(_, name) in $slots" #[name]="scope">
      <slot :name="name" v-bind="scope" />
    </template>
  </FormCreate>
</template>
