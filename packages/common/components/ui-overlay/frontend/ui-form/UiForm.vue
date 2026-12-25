<script setup lang="ts">
import type { FormRules } from '../form-types'
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiForm', inheritAttrs: false })
const props = defineProps<{
  model?: unknown
  rules?: FormRules
  labelPosition?: 'left' | 'right' | 'top'
  labelWidth?: string | number
  labelSuffix?: string
  inline?: boolean
  showMessage?: boolean
  inlineMessage?: boolean
  size?: '' | 'large' | 'default' | 'small'
  disabled?: boolean
  validateOnRuleChange?: boolean
  hideRequiredAsterisk?: boolean
  scrollToError?: boolean
  scrollIntoViewOptions?: ScrollIntoViewOptions | boolean
  requireAsteriskPosition?: 'left' | 'right'
  statusIcon?: boolean
  onSubmit?: (event: Event) => void
}>()
const { component, surface, exposed } = useUiSkinComponent('Form')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
