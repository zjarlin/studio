<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiCheckbox', inheritAttrs: false })
const props = defineProps<{
  modelValue?: boolean | string | number
  value?: string | number | boolean
  label?: string | number | boolean
  disabled?: boolean
  indeterminate?: boolean
  border?: boolean
  size?: '' | 'large' | 'default' | 'small'
  name?: string
  trueValue?: string | number | boolean
  falseValue?: string | number | boolean
}>()
const { component, surface, exposed } = useUiSkinComponent('Checkbox')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
