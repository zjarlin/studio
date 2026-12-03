<script setup lang="ts">
import { ElButton } from 'element-plus'
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps<{ title: string; closeLabel: string; moveLabel: string }>()
const emit = defineEmits<{ close: [] }>()
const form = ref<HTMLElement>()
const position = ref({ x: 0, y: 16 })
let observer: ResizeObserver | undefined
let drag: { pointerId: number; x: number; y: number; left: number; top: number } | undefined

// 只约束浮窗本身；没有遮罩或焦点陷阱，顶部工具与画布仍可操作。
function move(x: number, y: number) {
  const element = form.value
  const parent = element?.parentElement
  if (!element || !parent) return
  position.value = {
    x: Math.max(8, Math.min(x, parent.clientWidth - element.offsetWidth - 8)),
    y: Math.max(8, Math.min(y, parent.clientHeight - element.offsetHeight - 8))
  }
}
function start(event: PointerEvent) {
  if (event.button !== 0) return
  drag = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    left: position.value.x,
    top: position.value.y
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  event.preventDefault()
}
function track(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.pointerId) return
  move(drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y)
}
function end() {
  drag = undefined
}
function keyboard(event: KeyboardEvent) {
  const delta = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[
    event.key
  ]
  if (!delta) return
  event.preventDefault()
  move(position.value.x + delta[0]!, position.value.y + delta[1]!)
}
function close() {
  // 焦点在表单内时回到编辑器；从画布点选打开时不夺走焦点。
  if (form.value?.contains(document.activeElement)) {
    form.value.closest<HTMLElement>('.industrial-library')?.focus({ preventScroll: true })
  }
  emit('close')
}
onMounted(() => {
  const element = form.value!
  const parent = element.parentElement!
  move((parent.clientWidth - element.offsetWidth) * 0.65, 24)
  observer = new ResizeObserver(() => move(position.value.x, position.value.y))
  observer.observe(parent)
  observer.observe(element)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <section
    ref="form"
    class="floating-property-form"
    role="dialog"
    aria-modal="false"
    :aria-label="title"
    :style="{ left: position.x + 'px', top: position.y + 'px' }"
    @keydown.esc.stop.prevent="close"
    @keydown.stop
    @pointerdown.stop
    @click.stop
    @wheel.stop
  >
    <header class="floating-property-heading">
      <ElButton
        text
        class="floating-property-handle"
        :aria-label="moveLabel"
        :title="moveLabel"
        @pointerdown="start"
        @pointermove="track"
        @pointerup="end"
        @pointercancel="end"
        @lostpointercapture="end"
        @keydown="keyboard"
      >
        <span aria-hidden="true">⠿</span><strong>{{ title }}</strong>
      </ElButton>
      <ElButton text size="small" :aria-label="closeLabel" :title="closeLabel" @click="close">×</ElButton>
    </header>
    <form class="floating-property-body" @submit.prevent><slot /></form>
  </section>
</template>

<style scoped>
.floating-property-form {
  box-sizing: border-box;
  position: absolute;
  z-index: 8;
  display: flex;
  flex-direction: column;
  width: min(380px, calc(100% - 16px));
  max-height: calc(100% - 16px);
  border: 1px solid var(--scada-border-strong);
  border-radius: 12px;
  background: var(--scada-bg-panel);
  color: var(--scada-text);
  box-shadow: 0 16px 48px var(--scada-shadow);
  overflow: hidden;
}
.floating-property-heading {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-bottom: 1px solid var(--scada-edge);
}
/* 拖动把手与关闭按钮都是 el-button（text 形态）：
 * 这里只保留「可拖动」这一行为属性，背景/边框/焦点环归组件库。 */
.floating-property-heading .floating-property-handle {
  flex: 1;
  min-width: 0;
  height: auto;
  min-height: 0;
  padding: 2px 4px;
  justify-content: flex-start;
  gap: 8px;
  cursor: move;
  touch-action: none;
  text-align: left;
}
.floating-property-heading > .el-button + .el-button {
  margin-left: 0;
}
.floating-property-handle strong {
  overflow: hidden;
  text-overflow: ellipsis;
}
.floating-property-body {
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px;
  min-height: 0;
}
</style>
