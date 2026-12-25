<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiBacktop', inheritAttrs: false })

const props = withDefaults(defineProps<{
  target?: string
  visibilityHeight?: number
  right?: number
  bottom?: number
}>(), {
  target: '',
  visibilityHeight: 200,
  right: 40,
  bottom: 40,
})

const emit = defineEmits<{ click: [event: MouseEvent] }>()
const { component, surface, exposed } = useUiSkinComponent('Backtop')
defineExpose(exposed)
</script>

<template>
  <component
    :is="component"
    ref="surface"
    v-bind="$attrs"
    :target="props.target"
    :visibility-height="props.visibilityHeight"
    :right="props.right"
    :bottom="props.bottom"
    @click="emit('click', $event)"
  >
    <slot />
  </component>
</template>
