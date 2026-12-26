<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useAttrs, useId, useSlots, watch } from 'vue'

defineOptions({ name: 'BuiDialog', inheritAttrs: false })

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
  headerClass?: string
  bodyClass?: string
  footerClass?: string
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
  headerClass: '',
  bodyClass: '',
  footerClass: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  open: []
  opened: []
  close: []
  closed: []
}>()

const attrs = useAttrs()
const slots = useSlots()
const titleId = `bui-dialog-title-${useId()}`
const teleportTo = computed(() => props.appendTo || 'body')
const widthStyle = computed(() => typeof props.width === 'number' ? `${props.width}px` : props.width)
const overlayStyle = computed(() => props.alignCenter
  ? undefined
  : { alignItems: 'flex-start', paddingTop: props.top })
const dialogStyle = computed(() => [
  attrs.style,
  props.fullscreen
    ? { width: 'calc(100vw - 36px)', height: 'calc(100vh - 36px)' }
    : { width: widthStyle.value },
])
const sectionAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
const hasHeader = computed(() => Boolean(props.title || props.showClose || slots.header))

const visible = ref(props.modelValue)
let openState = false
function addKeyboardListener() {
  document.addEventListener('keydown', onKey)
}
function removeKeyboardListener() {
  document.removeEventListener('keydown', onKey)
}

function enter() {
  if (openState) {
    return
  }
  openState = true
  visible.value = true
  addKeyboardListener()
  emit('open')
  void nextTick(() => {
    if (openState) {
      emit('opened')
    }
  })
}

function leave(emitClosed: boolean) {
  if (!openState) {
    return
  }
  openState = false
  visible.value = false
  removeKeyboardListener()
  if (emitClosed) {
    void nextTick(() => emit('closed'))
  }
}

function syncOpen(value: boolean) {
  if (value) {
    enter()
    return
  }
  leave(true)
}

function finishClose() {
  leave(false)
  emit('update:modelValue', false)
  emit('close')
  void nextTick(() => emit('closed'))
}

function requestClose() {
  if (!visible.value) {
    return
  }
  if (props.beforeClose) {
    props.beforeClose(finishClose)
    return
  }
  finishClose()
}

function onOverlay(event: MouseEvent) {
  if (props.closeOnClickModal && event.target === event.currentTarget) {
    requestClose()
  }
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.closeOnPressEscape) {
    requestClose()
  }
}

watch(() => props.modelValue, syncOpen, { immediate: true })
onBeforeUnmount(removeKeyboardListener)
</script>

<template>
  <Teleport :to="teleportTo">
    <div
      v-if="visible"
      :class="['bui-dialog__overlay', { 'is-modal': modal }, modalClass]"
      :style="overlayStyle"
      @click="onOverlay"
    >
      <section
        v-bind="sectionAttrs"
        :class="['bui-dialog', attrs.class]"
        :style="dialogStyle"
        role="dialog"
        :aria-modal="modal ? 'true' : undefined"
        :aria-labelledby="title ? titleId : undefined"
      >
        <header v-if="hasHeader" :class="['bui-dialog__header', headerClass]">
          <slot name="header" :close="requestClose" :title-id="titleId">
            <span :id="titleId" class="bui-dialog__title">{{ title }}</span>
            <button
              v-if="showClose"
              type="button"
              class="bui-dialog__close"
              aria-label="关闭"
              @click="requestClose"
            >×</button>
          </slot>
        </header>
        <div :class="['bui-dialog__body', bodyClass]"><slot /></div>
        <footer v-if="$slots.footer" :class="['bui-dialog__footer', footerClass]">
          <slot name="footer" />
        </footer>
      </section>
    </div>
  </Teleport>
</template>
