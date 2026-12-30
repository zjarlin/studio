<script setup lang="ts">
import { useAttrs, type Component } from 'vue'
import UiButton from '../ui-button/UiButton.vue'

/**
 * 无头图标文字按钮：图标 + 文字的 UiButton 二次封装。
 *
 * 只把 `icon` 交给 UiButton（位置由皮肤决定），其余属性与默认插槽原样透传，
 * 因此 `text` / `plain` / `type` / `disabled` / `title` / `aria-*` / `@click` 照常可用。
 * 不注册 ui-skin 组件：它不是皮肤实现，而是对 Button 的无头二次封装。
 */
defineOptions({ name: 'UiIconTextButton', inheritAttrs: false })

const props = withDefaults(defineProps<{
  icon?: Component | string
}>(), {
  icon: undefined,
})

const attrs = useAttrs()
</script>

<template>
  <UiButton v-bind="attrs" :icon="props.icon">
    <slot />
  </UiButton>
</template>
