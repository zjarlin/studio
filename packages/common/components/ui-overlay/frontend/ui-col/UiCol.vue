<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiCol', inheritAttrs: false })
const props = defineProps<{
  span?: number
  offset?: number
  push?: number
  pull?: number
  xs?: unknown
  sm?: unknown
  md?: unknown
  lg?: unknown
  xl?: unknown
  tag?: string
}>()
const { component, surface, exposed } = useUiSkinComponent('Col')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
