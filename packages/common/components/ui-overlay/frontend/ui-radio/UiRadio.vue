<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiRadio', inheritAttrs: false })
const props = defineProps<{
  modelValue?: unknown
  value?: unknown
  label?: string | number | boolean
  disabled?: boolean
  border?: boolean
  size?: '' | 'large' | 'default' | 'small'
  name?: string
}>()
const { component, surface, exposed } = useUiSkinComponent('Radio')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
