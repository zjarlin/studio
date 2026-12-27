<script setup lang="ts">
import { h, useAttrs, useSlots, type Component } from 'vue'
import UiButton from '../ui-button/UiButton.vue'
import UiTooltip from '../ui-tooltip/UiTooltip.vue'

/**
 * 无头图标按钮：UiTooltip 包一层 UiButton 圆形图标按钮。
 *
 * 用 h() 直接透传 attrs / slots，只补圆形图标与「提示文字即无障碍名称」两项默认行为。
 * 不注册 ui-skin 组件：它不是皮肤实现，而是对 Button + Tooltip 的无头二次封装。
 */
defineOptions({ name: 'UiIconButton', inheritAttrs: false })

const props = withDefaults(defineProps<{
  icon?: Component | string
  /** 悬浮提示文字，同时作为无障碍名称缺省值。 */
  content?: string
  placement?: string
  /** 切换型按钮的选中态，映射为 aria-pressed。 */
  pressed?: boolean
}>(), {
  icon: undefined,
  content: '',
  placement: 'top',
  pressed: false,
})

const attrs = useAttrs()
const slots = useSlots()
</script>

<template>
  <component :is="h(UiTooltip, {
    content: props.content,
    placement: props.placement,
    disabled: !props.content,
  }, () => h(UiButton, {
    ...attrs,
    icon: props.icon,
    text: true,
    circle: true,
    'aria-label': attrs['aria-label'] ?? props.content,
    'aria-pressed': props.pressed ? 'true' : undefined,
  }, slots.default?.()))" />
</template>
