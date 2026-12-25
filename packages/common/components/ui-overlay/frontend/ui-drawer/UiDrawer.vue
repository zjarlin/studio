<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

/** 无头抽屉：受控状态、方向、尺寸与插槽由核心持有，视觉与动画由当前皮肤提供。 */
defineOptions({ name: 'UiDrawer', inheritAttrs: false })

const props = withDefaults(defineProps<{
  modelValue?: boolean
  title?: string
  direction?: 'rtl' | 'ltr' | 'ttb' | 'btt'
  size?: string | number
  withHeader?: boolean
  modal?: boolean
  appendToBody?: boolean
  appendTo?: string | HTMLElement
  lockScroll?: boolean
  closeOnClickModal?: boolean
  closeOnPressEscape?: boolean
  showClose?: boolean
  destroyOnClose?: boolean
  beforeClose?: (done: () => void) => void
}>(), {
  modelValue: false,
  title: '',
  direction: 'rtl',
  size: '30%',
  withHeader: true,
  modal: true,
  appendToBody: false,
  lockScroll: true,
  closeOnClickModal: true,
  closeOnPressEscape: true,
  showClose: true,
  destroyOnClose: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  open: []
  opened: []
  close: []
  closed: []
}>()
const { component, surface, exposed } = useUiSkinComponent('Drawer')
defineExpose(exposed)
</script>

<template>
  <component
    :is="component"
    ref="surface"
    v-bind="$attrs"
    :model-value="props.modelValue"
    :title="props.title"
    :direction="props.direction"
    :size="props.size"
    :with-header="props.withHeader"
    :modal="props.modal"
    :append-to-body="props.appendToBody"
    :append-to="props.appendTo"
    :lock-scroll="props.lockScroll"
    :close-on-click-modal="props.closeOnClickModal"
    :close-on-press-escape="props.closeOnPressEscape"
    :show-close="props.showClose"
    :destroy-on-close="props.destroyOnClose"
    :before-close="props.beforeClose"
    @update:model-value="emit('update:modelValue', $event)"
    @open="emit('open')"
    @opened="emit('opened')"
    @close="emit('close')"
    @closed="emit('closed')"
  >
    <template v-if="$slots.header" #header="scope">
      <slot name="header" v-bind="scope || {}" />
    </template>
    <slot />
    <template v-if="$slots.footer" #footer="scope">
      <slot name="footer" v-bind="scope || {}" />
    </template>
  </component>
</template>
