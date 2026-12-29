<script setup lang="ts">
import type { Component } from 'vue'
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiSubMenu', inheritAttrs: false })
const props = withDefaults(defineProps<{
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
}>(), {
  // 不显式给默认值时，Vue 的 Boolean prop 在未传入时会变成 false，
  // 这会把 Element Plus 一级横向子菜单的弹层强制留在顶栏里，被顶栏的 overflow:hidden 裁切。
  // 保留 undefined，让皮肤组件按自己的默认行为（一级弹层挂到 body）处理。
  teleported: undefined
})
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
