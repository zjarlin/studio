<script setup lang="ts">
import { computed, useAttrs } from 'vue'
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiIcon', inheritAttrs: false })
const { component, surface, exposed } = useUiSkinComponent('Icon')
defineExpose(exposed)

/**
 * 只转发真正有值的属性：`useAttrs()` 在每次重渲染后都会给出新的对象，若原样 `v-bind`，
 * `style` 可能是 `undefined`，Vue 的 `mergeProps` 会把它和子组件模板里的内联样式相减，
 * 结果把 `width/height` 一起抹掉（图标 svg 塌成 0×0）。空值直接不传，子组件自己的样式才留得住。
 */
const forwardAttrs = computed(() => {
  const out: Record<string, unknown> = {}
  const attrs = useAttrs()
  for (const key of Object.keys(attrs)) {
    const value = attrs[key]
    if (value !== undefined && value !== null) out[key] = value
  }
  return out
})
</script>

<template>
  <component :is="component" ref="surface" v-bind="forwardAttrs">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
