<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ContextMenuItem } from './context-menu'

const props = defineProps<{
  x: number
  y: number
  items: ContextMenuItem[]
  label: string
}>()
const emit = defineEmits<{
  command: [command: string]
  close: []
}>()

const root = ref<HTMLElement>()
const position = ref({ left: props.x, top: props.y })
const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
/** 选中命令后焦点交给后续对话框，不再抢回触发元素。 */
let commandChosen = false

const enabledItems = () =>
  Array.from(root.value?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])

async function place() {
  await nextTick()
  const menu = root.value
  if (!menu) return
  const rect = menu.getBoundingClientRect()
  const margin = 6
  const left =
    props.x + rect.width > window.innerWidth - margin
      ? Math.max(margin, props.x - rect.width)
      : props.x
  const top =
    props.y + rect.height > window.innerHeight - margin
      ? Math.max(margin, props.y - rect.height)
      : props.y
  position.value = { left, top }
  enabledItems()[0]?.focus()
}

function choose(item: ContextMenuItem) {
  if (item.disabled) return
  commandChosen = true
  emit('command', item.command)
  emit('close')
}

function moveFocus(step: number) {
  const items = enabledItems()
  if (!items.length) return
  const current = items.indexOf(document.activeElement as HTMLButtonElement)
  const next = (current + step + items.length) % items.length
  items[next]?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveFocus(1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveFocus(-1)
  } else if (event.key === 'Home') {
    event.preventDefault()
    enabledItems()[0]?.focus()
  } else if (event.key === 'End') {
    event.preventDefault()
    const items = enabledItems()
    items[items.length - 1]?.focus()
  } else if (event.key === 'Tab') {
    emit('close')
  }
}

function onPointerDown(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) emit('close')
}

function onWindowChange() {
  emit('close')
}

/**
 * 只在用户主动滚动（滚轮/触摸）时关闭。
 * 页面的程序化滚动（焦点对齐、列表自动滚动）不应把指针锚定的固定菜单关掉。
 */
function onUserScroll() {
  emit('close')
}

onMounted(() => {
  void place()
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('keydown', onKeydown, true)
  window.addEventListener('resize', onWindowChange)
  window.addEventListener('wheel', onUserScroll, { passive: true })
  window.addEventListener('touchmove', onUserScroll, { passive: true })
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true)
  document.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('resize', onWindowChange)
  window.removeEventListener('wheel', onUserScroll)
  window.removeEventListener('touchmove', onUserScroll)
  if (!commandChosen) previousFocus?.focus?.()
})
watch(() => [props.x, props.y], place)

defineExpose({ focusFirst: () => enabledItems()[0]?.focus() })
</script>

<template>
  <Teleport to="body">
    <div
      ref="root"
      class="workspace-context-menu"
      role="menu"
      :aria-label="label"
      :style="{ left: `${position.left}px`, top: `${position.top}px` }"
      @contextmenu.prevent
      @pointerdown.stop
    >
      <template v-for="item in items" :key="item.command">
        <div v-if="item.divided" class="menu-separator" role="separator" />
        <button
          type="button"
          role="menuitem"
          class="menu-item"
          :class="{ danger: item.danger }"
          :disabled="item.disabled"
          @click="choose(item)"
        >
          {{ item.label }}
        </button>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.workspace-context-menu {
  position: fixed;
  z-index: 3000;
  min-width: 148px;
  padding: 4px;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  box-shadow: var(--el-box-shadow-light);
  font-size: 12px;
}
.menu-item {
  display: block;
  width: 100%;
  height: 28px;
  padding: 0 10px;
  color: inherit;
  background: transparent;
  border: 0;
  border-radius: 3px;
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.menu-item:hover:not(:disabled),
.menu-item:focus-visible {
  background: var(--el-fill-color);
  outline: none;
}
.menu-item.danger {
  color: var(--el-color-danger);
}
.menu-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.menu-separator {
  height: 1px;
  margin: 4px 2px;
  background: var(--el-border-color-lighter);
}
</style>
