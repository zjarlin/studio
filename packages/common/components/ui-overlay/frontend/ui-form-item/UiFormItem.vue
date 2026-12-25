<script setup lang="ts">
import type { FormItemRule } from '../form-types'
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiFormItem', inheritAttrs: false })
const props = defineProps<{
  prop?: string | string[]
  label?: string
  labelWidth?: string | number
  required?: boolean
  rules?: FormItemRule | FormItemRule[]
  error?: string
  showMessage?: boolean
  inlineMessage?: boolean
  size?: '' | 'large' | 'default' | 'small'
  for?: string
  validateStatus?: '' | 'success' | 'error' | 'validating'
  statusIcon?: boolean
}>()
const { component, surface, exposed } = useUiSkinComponent('FormItem')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
