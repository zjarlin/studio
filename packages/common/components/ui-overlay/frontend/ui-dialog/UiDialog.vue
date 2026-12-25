<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

/** 无头弹窗：受控状态、共享 props 与插槽由核心持有，DOM 和动画由当前皮肤提供。 */
defineOptions({ name: 'UiDialog', inheritAttrs: false })

const props = withDefaults(defineProps<{
  modelValue?: boolean
  title?: string
  width?: string | number
  top?: string
  fullscreen?: boolean
  modal?: boolean
  appendToBody?: boolean
  appendTo?: string | HTMLElement
  lockScroll?: boolean
  closeOnClickModal?: boolean
  closeOnPressEscape?: boolean
  showClose?: boolean
  destroyOnClose?: boolean
  alignCenter?: boolean
  draggable?: boolean
  overflow?: boolean
  modalClass?: string
  beforeClose?: (done: () => void) => void
}>(), {
  modelValue: false,
  title: '',
  width: '50%',
  top: '15vh',
  fullscreen: false,
  modal: true,
  appendToBody: false,
  lockScroll: true,
  closeOnClickModal: true,
  closeOnPressEscape: true,
  showClose: true,
  destroyOnClose: false,
  alignCenter: false,
  draggable: false,
  overflow: false,
  modalClass: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  open: []
  opened: []
  close: []
  closed: []
}>()
const { component, surface, exposed } = useUiSkinComponent('Dialog')
defineExpose(exposed)
</script>

<template>
  <component
    :is="component"
    ref="surface"
    v-bind="$attrs"
    :model-value="props.modelValue"
    :title="props.title"
    :width="props.width"
    :top="props.top"
    :fullscreen="props.fullscreen"
    :modal="props.modal"
    :append-to-body="props.appendToBody"
    :append-to="props.appendTo"
    :lock-scroll="props.lockScroll"
    :close-on-click-modal="props.closeOnClickModal"
    :close-on-press-escape="props.closeOnPressEscape"
    :show-close="props.showClose"
    :destroy-on-close="props.destroyOnClose"
    :align-center="props.alignCenter"
    :draggable="props.draggable"
    :overflow="props.overflow"
    :modal-class="props.modalClass"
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
