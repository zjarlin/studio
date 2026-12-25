<script setup lang="ts">
import type { Component } from 'vue'
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiSelect', inheritAttrs: false })
const props = defineProps<{
  modelValue?: unknown
  multiple?: boolean
  disabled?: boolean
  clearable?: boolean
  filterable?: boolean
  allowCreate?: boolean
  defaultFirstOption?: boolean
  remote?: boolean
  remoteMethod?: (query: string) => void
  loading?: boolean
  placeholder?: string
  size?: '' | 'large' | 'default' | 'small'
  collapseTags?: boolean
  collapseTagsTooltip?: boolean
  maxCollapseTags?: number
  multipleLimit?: number
  filterMethod?: (query: string) => void
  noMatchText?: string
  noDataText?: string
  noResultsText?: string
  reserveKeyword?: boolean
  valueKey?: string
  autocomplete?: string
  teleported?: boolean
  popperClass?: string
  persistent?: boolean
  clearIcon?: Component | string
  suffixIcon?: Component | string
  prefixIcon?: Component | string
  emptyValues?: unknown[]
  valueOnClear?: unknown
  fitInputWidth?: boolean
}>()
const { component, surface, exposed } = useUiSkinComponent('Select')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
