<!--
  竖向图标栏：一列等宽按钮，只有一个处于选中态。

  用途是「根级切换」——分栏浏览第一栏的根节点、设置面板的一级分区。
  它只负责选中态与键盘焦点，图标怎么画由 #icon 插槽决定，组件不读任何图标库，
  也不认业务字段：`data` 原样带回给宿主。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { IconRailEntry } from './types'

defineOptions({ name: 'IconRail' })

const props = withDefaults(
  defineProps<{
    items: IconRailEntry[]
    /** 当前选中 id。 */
    activeId?: string
    /** 可访问名称（如「工作台分区」）。 */
    label?: string
    /** 是否在图标下显示文字；关掉就只剩图标 + title。 */
    showLabel?: boolean
    disabled?: boolean
  }>(),
  { items: () => [], activeId: '', label: '', showLabel: true, disabled: false }
)
const emit = defineEmits<{
  select: [item: IconRailEntry, index: number]
}>()

const nav = ref<HTMLElement>()
const entries = computed(() => props.items)

function isActive(item: IconRailEntry) {
  return item.id === props.activeId
}

/** 漫游 tabindex：选中项可 Tab 进来；没有选中时让第一项可及。 */
function tabindex(item: IconRailEntry, index: number) {
  if (isActive(item)) return 0
  if (!props.activeId || !entries.value.some(isActive)) return index === 0 ? 0 : -1
  return -1
}

function select(item: IconRailEntry, index: number) {
  if (props.disabled || item.disabled) return
  emit('select', item, index)
}

/** 上下键在整栏内移动焦点（跳过禁用项），Enter / Space 由按钮自身触发 click。 */
function onKeydown(event: KeyboardEvent, index: number) {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(event.key)) return
  const buttons = Array.from(
    nav.value?.querySelectorAll<HTMLButtonElement>('[data-rail-entry]') ?? []
  ).filter((button) => !button.disabled)
  if (!buttons.length) return
  event.preventDefault()
  const current = buttons.findIndex((button) => button === event.currentTarget)
  const delta = event.key === 'ArrowDown' ? 1 : -1
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : Math.min(buttons.length - 1, Math.max(0, (current < 0 ? index : current) + delta))
  buttons[next]?.focus()
}
</script>

<template>
  <nav ref="nav" class="icon-rail" :class="{ 'is-disabled': disabled }" :aria-label="label">
    <button
      v-for="(item, index) in entries"
      :key="item.id"
      type="button"
      class="icon-rail__entry"
      :class="{ 'is-active': isActive(item) }"
      :aria-current="isActive(item) ? 'page' : undefined"
      :aria-label="showLabel ? undefined : item.label"
      :title="item.label"
      :disabled="item.disabled || disabled"
      :tabindex="tabindex(item, index)"
      data-rail-entry
      @click="select(item, index)"
      @keydown="onKeydown($event, index)"
    >
      <span class="icon-rail__icon">
        <slot name="icon" :item="item" :active="isActive(item)">{{ item.label.slice(0, 1) }}</slot>
      </span>
      <span v-if="showLabel" class="icon-rail__label">{{ item.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.icon-rail {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  flex: 0 0 auto;
  width: var(--icon-rail-width, 68px);
  padding: 6px;
  overflow-y: auto;
  border-right: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-light);
}
.icon-rail__entry {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 2px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--el-text-color-regular);
  font: inherit;
  cursor: pointer;
}
.icon-rail__entry:hover {
  background: var(--el-fill-color);
}
.icon-rail__entry:focus-visible {
  outline: 2px solid var(--el-color-primary-light-5);
  outline-offset: -2px;
}
.icon-rail__entry.is-active {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.icon-rail__entry:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.icon-rail__icon {
  display: flex;
  width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
}
.icon-rail__entry:nth-child(5n + 1) .icon-rail__icon {
  color: #2563eb;
}

.icon-rail__entry:nth-child(5n + 2) .icon-rail__icon {
  color: #16a34a;
}

.icon-rail__entry:nth-child(5n + 3) .icon-rail__icon {
  color: #f59e0b;
}

.icon-rail__entry:nth-child(5n + 4) .icon-rail__icon {
  color: #ec4899;
}

.icon-rail__entry:nth-child(5n + 5) .icon-rail__icon {
  color: #0ea5e9;
}

.icon-rail__label {
  /* 工作台根级导轨沿用后台双栏左栏的形态：文字竖排、按字直立。 */
  writing-mode: vertical-rl;
  text-orientation: upright;
  max-height: 100%;
  overflow: hidden;
  letter-spacing: 1px;
  font-size: 11px;
  line-height: 1;
}
</style>
