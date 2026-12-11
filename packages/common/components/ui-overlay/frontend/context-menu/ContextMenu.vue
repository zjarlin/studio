<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Icon } from '@zjarlin/ui-icon/icon'
import { clampToViewport } from './position.mjs'
import type { ContextMenuItem } from './types'

/**
 * 指针处的右键菜单：纯展示件。
 *
 * 只做四件事——把面板摆在指针附近并夹在视口内、点遮罩 / Esc 关闭、点条目把命令键回传、
 * 键盘可达（方向键在条目间移动、Enter 选中、关闭后焦点回到原处）。
 *
 * 它不认识「菜单」「权限」「路由」这类概念：拿到的是一组 `{ key, label }`，回传的也是 `key`。
 * 任何需要「右键弹一组动作」的地方都能直接用，不需要再写一份定位与关闭逻辑。
 */
const props = defineProps<{
  /** 是否显示。由调用方持有，组件不自开门。 */
  visible: boolean
  /** 指针位置（clientX / clientY）。 */
  x: number
  y: number
  items: ContextMenuItem[]
}>()

const emit = defineEmits<{ select: [key: string]; close: [] }>()

const menuRef = ref<HTMLElement>()
const position = ref({ left: 0, top: 0 })
/** 打开前的焦点：关闭时还回去，键盘用户不会「按 Esc 之后不知道自己在哪里」。 */
let previousFocus: HTMLElement | null = null

const place = async () => {
  position.value = { left: props.x, top: props.y }
  await nextTick()
  const element = menuRef.value
  if (!element) return
  // 先在指针处渲染一帧，量出真实尺寸再夹回视口内：
  // 只用 CSS 猜边（固定向右下展开）遇到贴右边 / 贴底部的菜单就会溢出屏幕。
  const rect = element.getBoundingClientRect()
  position.value = clampToViewport({
    x: props.x,
    y: props.y,
    width: rect.width,
    height: rect.height,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight
  })
}

watch(
  () => [props.visible, props.x, props.y],
  () => {
    if (props.visible) void place()
  },
  { immediate: true }
)

const entries = () => [
  ...(menuRef.value?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
]

watch(
  () => props.visible,
  async (visible) => {
    if (visible) {
      previousFocus = document.activeElement as HTMLElement | null
      await nextTick()
      entries()[0]?.focus()
      return
    }
    previousFocus?.focus?.()
    previousFocus = null
  }
)

const style = computed(() => ({ left: `${position.value.left}px`, top: `${position.value.top}px` }))

const move = (step: 1 | -1) => {
  const list = entries()
  if (list.length === 0) return
  const current = list.indexOf(document.activeElement as HTMLElement)
  list[(current + step + list.length) % list.length]?.focus()
}

const handleKeydown = (event: KeyboardEvent) => {
  if (!props.visible) return
  if (event.key === 'Escape') {
    emit('close')
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  // 不 preventDefault 的话方向键会滚动底下的页面，菜单本身不动。
  event.preventDefault()
  move(event.key === 'ArrowDown' ? 1 : -1)
}

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="context-menu__backdrop"
      @mousedown="emit('close')"
      @contextmenu.prevent="emit('close')"
    />
    <ul
      v-if="visible"
      ref="menuRef"
      class="context-menu"
      role="menu"
      :style="style"
      @contextmenu.prevent
    >
      <li
        v-for="item in items"
        :key="item.key"
        role="menuitem"
        tabindex="-1"
        :class="['context-menu__item', { 'is-divided': item.divided, 'is-danger': item.danger }]"
        @click="emit('select', item.key)"
        @keydown.enter.prevent="emit('select', item.key)"
      >
        <Icon v-if="item.icon" :icon="item.icon" class="context-menu__icon" />
        <span>{{ item.label }}</span>
      </li>
    </ul>
  </Teleport>
</template>

<style scoped>
.context-menu__backdrop {
  position: fixed;
  inset: 0;
  z-index: 2999;
}

.context-menu {
  position: fixed;
  z-index: 3000;
  min-width: 168px;
  margin: 0;
  padding: 4px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-bg-color-overlay);
  box-shadow: var(--el-box-shadow-light);
  list-style: none;
}

.context-menu__item {
  display: flex;
  align-items: center;
  padding: 6px 12px;
  border-radius: 4px;
  color: var(--el-text-color-regular);
  font-size: 13px;
  line-height: 22px;
  cursor: pointer;
  outline: none;
}

.context-menu__icon {
  margin-right: 8px;
}

.context-menu__item:hover,
.context-menu__item:focus-visible {
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
}

.context-menu__item.is-divided {
  margin-top: 4px;
  border-top: 1px solid var(--el-border-color-lighter);
  border-radius: 0 0 4px 4px;
  padding-top: 8px;
}

.context-menu__item.is-danger {
  color: var(--el-color-danger);
}
</style>
