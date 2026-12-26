<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useAttrs, useId, useSlots, watch } from 'vue'

defineOptions({ name: 'BuiDrawer', inheritAttrs: false })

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
  modalClass?: string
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
  modalClass: '',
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
const titleId = `bui-drawer-title-${useId()}`
const teleportTo = computed(() => props.appendTo || 'body')
const sizeStyle = computed(() => typeof props.size === 'number' ? `${props.size}px` : props.size)
const horizontal = computed(() => props.direction === 'ltr' || props.direction === 'rtl')
const overlayStyle = computed(() => {
  if (horizontal.value) {
    return {
      alignItems: 'stretch',
      justifyContent: props.direction === 'ltr' ? 'flex-start' : 'flex-end',
      padding: '0',
    }
  }
  return {
    alignItems: 'stretch',
    flexDirection: 'column' as const,
    justifyContent: props.direction === 'ttb' ? 'flex-start' : 'flex-end',
    padding: '0',
  }
})
const drawerStyle = computed(() => [
  attrs.style,
  horizontal.value
    ? { width: sizeStyle.value, height: '100%' }
    : { width: '100%', height: sizeStyle.value },
])
const sectionAttrs = computed(() => {
  const { class: _class, style: _style, ...rest } = attrs
  return rest
})
const drawerClass = computed(() => [
  'bui-drawer',
  `is-${props.direction}`,
  attrs.class,
])
const hasHeader = computed(() => props.withHeader && Boolean(props.title || props.showClose || slots.header))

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
      <aside
        v-bind="sectionAttrs"
        :class="drawerClass"
        :style="drawerStyle"
        role="dialog"
        :aria-modal="modal ? 'true' : undefined"
        :aria-labelledby="title ? titleId : undefined"
      >
        <header v-if="hasHeader" class="bui-drawer__header">
          <slot name="header" :close="requestClose" :title-id="titleId">
            <span :id="titleId" class="bui-drawer__title">{{ title }}</span>
            <button
              v-if="showClose"
              type="button"
              class="bui-dialog__close"
              aria-label="关闭"
              @click="requestClose"
            >×</button>
          </slot>
        </header>
        <div class="bui-drawer__body"><slot /></div>
        <footer v-if="$slots.footer" class="bui-dialog__footer"><slot name="footer" /></footer>
      </aside>
    </div>
  </Teleport>
</template>
