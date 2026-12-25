<script setup lang="ts">
import type { Component } from 'vue'
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiSubMenu', inheritAttrs: false })
const props = defineProps<{
  index: string
  title?: string
  popperClass?: string
  disabled?: boolean
  teleported?: boolean
  popperOffset?: number
  showTimeout?: number
  hideTimeout?: number
  expandCloseIcon?: Component | string
  expandOpenIcon?: Component | string
  collapseCloseIcon?: Component | string
  collapseOpenIcon?: Component | string
}>()
const { component, surface, exposed } = useUiSkinComponent('SubMenu')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
