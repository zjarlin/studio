<script setup lang="ts">
import type { Component } from 'vue'
import { useUiSkinComponent } from '../ui-skin'

/**
 * 无头按钮：结构、可访问性与交互在这里，视觉由当前 UI 皮肤决定。
 *
 * 无头层不 import 任何视觉库，所以切换皮肤不会改变业务模板。
 */
defineOptions({ name: 'UiButton', inheritAttrs: false })

const props = withDefaults(defineProps<{
  type?: '' | 'primary' | 'success' | 'warning' | 'danger' | 'info'
  size?: 'small' | 'default' | 'large'
  loading?: boolean
  disabled?: boolean
  text?: boolean
  link?: boolean
  plain?: boolean
  round?: boolean
  circle?: boolean
  nativeType?: 'button' | 'submit' | 'reset'
  icon?: Component | string
  title?: string
}>(), {
  type: '',
  size: 'default',
  loading: false,
  disabled: false,
  text: false,
  link: false,
  plain: false,
  round: false,
  circle: false,
  nativeType: 'button',
  icon: undefined,
  title: '',
})

const emit = defineEmits<{ click: [event: MouseEvent] }>()
const { component, surface, exposed } = useUiSkinComponent('Button')
defineExpose(exposed)
</script>

<template>
  <component
    :is="component"
    ref="surface"
    v-bind="$attrs"
    :type="props.type"
    :size="props.size"
    :loading="props.loading"
    :disabled="props.disabled"
    :text="props.text"
    :link="props.link"
    :plain="props.plain"
    :round="props.round"
    :circle="props.circle"
    :native-type="props.nativeType"
    :icon="props.icon"
    :title="props.title"
    @click="emit('click', $event)"
  >
    <slot />
  </component>
</template>
