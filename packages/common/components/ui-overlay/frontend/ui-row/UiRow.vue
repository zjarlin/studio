<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiRow', inheritAttrs: false })
const props = defineProps<{
  gutter?: number | string
  justify?: string
  align?: string
  tag?: string
  wrap?: boolean
}>()
const { component, surface, exposed } = useUiSkinComponent('Row')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
