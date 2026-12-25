<script setup lang="ts">
import { useUiSkinComponent, type UiSkinComponentExposure } from '../ui-skin'

defineOptions({ name: 'UiTooltip', inheritAttrs: false })

const props = withDefaults(defineProps<{
  content?: string
  placement?: string
  disabled?: boolean
}>(), {
  content: '',
  placement: 'top',
  disabled: false,
})

const { component, surface, exposed } = useUiSkinComponent('Tooltip')
function onOpen() {
  exposed.onOpen?.()
}
function hide() {
  exposed.hide?.()
}
const api = new Proxy({} as UiSkinComponentExposure, {
  get(_target, key) {
    if (key === 'onOpen') {
      return onOpen
    }
    if (key === 'hide') {
      return hide
    }
    return (exposed as Record<PropertyKey, unknown>)[key]
  },
})
defineExpose(api)
</script>

<template>
  <component
    :is="component"
    ref="surface"
    v-bind="$attrs"
    :content="props.content"
    :placement="props.placement"
    :disabled="props.disabled"
  >
    <slot />
  </component>
</template>
