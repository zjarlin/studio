<!--
  分栏浏览（Finder 分栏视图）：点一栏里的条目，右边展开下一栏。

  为什么不是卡片矩阵：图元、画面、接口这类目录一多，网格只能靠滚动和搜索找东西，
  层级关系完全消失。分栏把「我在哪一层、旁边还有什么」一直摆在屏幕上，
  路径就是数据，宿主可以把它直接映射到 URL 或面包屑。

  组件只认 id / label / children；业务语义（图标、数量、右键菜单、新建入口）全部走插槽与事件。
-->
<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import { ArrowRight, Document, Folder } from '@element-plus/icons-vue'
import {
  buildColumns,
  descendSelection,
  edgeSelection,
  isExpandable,
  moveSelection,
  resolvePath,
  selectAt
} from './columns.mjs'
import type { FinderNode, FinderSlice } from './types'

defineOptions({ name: 'Finder' })

const props = withDefaults(
  defineProps<{
    /** 根层的同级节点。 */
    items: FinderNode[]
    /** 选中路径（v-model:path）；不传时组件自己维护。 */
    path?: string[]
    /** 每栏固定宽度（px）；容器放不下的列横向滚动。 */
    columnWidth?: number
    /** 可访问名称；宿主传入已翻译文案。 */
    label?: string
    /** 空栏提示；宿主传入已翻译文案。 */
    emptyText?: string
    disabled?: boolean
  }>(),
  {
    items: () => [],
    path: () => [],
    columnWidth: 220,
    label: '',
    emptyText: '',
    disabled: false
  }
)
const emit = defineEmits<{
  'update:path': [path: string[]]
  /** 用户改变了选中项（鼠标或键盘）。 */
  select: [node: FinderNode, depth: number, path: string[]]
  /** 双击或 Enter：叶子项进入、目录项默认动作由宿主决定。 */
  open: [node: FinderNode, depth: number, path: string[]]
  contextmenu: [node: FinderNode, event: MouseEvent, depth: number]
}>()

const scroller = ref<HTMLElement>()
const innerPath = ref<string[]>([])
const columns = computed(() => buildColumns(props.items, innerPath.value))

function samePath(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

// 受控时以宿主的 path 为准：解析失败的尾段直接丢掉（元数据被删、换了数据源）。
watch(
  () => props.items,
  () => {
    innerPath.value = resolvePath(props.items, innerPath.value)
  }
)
watch(
  () => props.path,
  (value) => {
    const next = resolvePath(props.items, value ?? [])
    if (!samePath(next, innerPath.value)) innerPath.value = next
  },
  { immediate: true, deep: true }
)
watch(innerPath, async () => {
  await nextTick()
  revealLastColumn()
})

function revealLastColumn() {
  const depth = columns.value[columns.value.length - 1]?.depth ?? 0
  const column = scroller.value?.querySelector<HTMLElement>(`[data-depth="${depth}"]`)
  if (!column) return
  column.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  column.querySelector<HTMLElement>('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' })
}

/** 选中一项；返回是否真的改变了选中路径（重复点同一项不发事件）。 */
function selectNode(depth: number, node: FinderNode) {
  if (props.disabled || node.disabled) return false
  const next = selectAt(props.items, innerPath.value, depth, node.id)
  if (samePath(next, innerPath.value)) return false
  innerPath.value = next
  emit('update:path', next)
  emit('select', node, depth, next)
  return true
}

/** 双击或 Enter：先选中，再交给宿主决定打开什么。 */
function activate(depth: number, node: FinderNode) {
  if (props.disabled || node.disabled) return
  selectNode(depth, node)
  emit('open', node, depth, [...innerPath.value])
}

function onContextMenu(event: MouseEvent, depth: number, node: FinderNode) {
  if (props.disabled) return
  selectNode(depth, node)
  emit('contextmenu', node, event, depth)
}

async function focusColumn(depth: number) {
  await nextTick()
  const column = scroller.value?.querySelector<HTMLElement>(`[data-depth="${depth}"]`)
  column?.querySelector<HTMLElement>('[role="option"][tabindex="0"]')?.focus()
  column?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

async function applySelection(depth: number, id: string | null) {
  if (!id) return
  const node = columns.value[depth]?.items.find((item) => item.id === id)
  if (!node) return
  selectNode(depth, node)
  await focusColumn(depth)
}

async function onKeydown(event: KeyboardEvent, depth: number, node: FinderNode) {
  if (props.disabled) return
  const column = columns.value[depth]
  if (!column) return
  // 焦点落在未选中的行上（脚本聚焦、读屏漫游）时先把选中拉回来：
  // 否则方向键会拿「当前选中项」的祖先链去定位另一个节点的子节点，结果无处安放。
  if (column.selectedId !== node.id) selectNode(depth, node)
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      event.preventDefault()
      const delta = event.key === 'ArrowDown' ? 1 : -1
      await applySelection(depth, moveSelection(column.items, node.id, delta))
      return
    }
    case 'Home':
    case 'End':
      event.preventDefault()
      await applySelection(
        depth,
        edgeSelection(column.items, event.key === 'End' ? 'last' : 'first')
      )
      return
    case 'ArrowRight': {
      const childId = descendSelection(column.items, node.id)
      if (childId == null) return
      event.preventDefault()
      await applySelection(depth + 1, childId)
      return
    }
    case 'ArrowLeft':
      if (depth === 0) return
      event.preventDefault()
      await focusColumn(depth - 1)
      return
    case 'Enter':
    case ' ':
      event.preventDefault()
      activate(depth, node)
      return
    default:
  }
}

/** 这一项点下去会不会多出一栏（叶子 / 空目录 / 显式声明）。 */
function expandable(node: FinderNode) {
  return isExpandable(node)
}

function isFirstEnabled(column: FinderSlice, index: number) {
  return index === column.items.findIndex((item) => !item.disabled)
}

function itemTabindex(column: FinderSlice, node: FinderNode, index: number) {
  if (column.selectedId === node.id) return 0
  if (column.selectedId == null && !node.disabled && isFirstEnabled(column, index)) return 0
  return -1
}

/** 宿主切换根节点后把焦点送回第一栏。 */
async function focusFirst() {
  await focusColumn(0)
}

defineExpose({ focusFirst, selectedPath: innerPath })
</script>

<template>
  <div
    class="finder"
    :class="{ 'is-disabled': disabled }"
    :style="{ '--finder-column-width': `${columnWidth}px` }"
  >
    <div ref="scroller" class="finder__scroller">
      <section
        v-for="column in columns"
        :key="column.depth"
        class="finder__column"
        :data-depth="column.depth"
        :aria-label="label ? `${label} ${column.depth + 1}` : undefined"
      >
        <div v-if="$slots['column-header']" class="finder__header">
          <slot name="column-header" :depth="column.depth" :parent="column.parentId" />
        </div>
        <ul class="finder__list" role="listbox" :aria-label="label || undefined">
          <li
            v-for="(node, index) in column.items"
            :key="node.id"
            class="finder__item"
            :class="{ 'is-selected': column.selectedId === node.id, 'is-disabled': node.disabled }"
            role="option"
            :data-node-id="node.id"
            :data-selected="column.selectedId === node.id ? 'true' : undefined"
            :aria-selected="column.selectedId === node.id"
            :aria-disabled="node.disabled ? 'true' : undefined"
            :tabindex="itemTabindex(column, node, index)"
            @click="selectNode(column.depth, node)"
            @dblclick="activate(column.depth, node)"
            @contextmenu.prevent="onContextMenu($event, column.depth, node)"
            @keydown="onKeydown($event, column.depth, node)"
          >
            <span class="finder__glyph">
              <slot name="icon" :node="node" :has-children="expandable(node)">
                <ElIcon>
                  <Folder v-if="expandable(node)" />
                  <Document v-else />
                </ElIcon>
              </slot>
            </span>
            <span class="finder__label">{{ node.label }}</span>
            <slot name="badge" :node="node" />
            <ElIcon v-if="expandable(node)" class="finder__chevron">
              <ArrowRight />
            </ElIcon>
          </li>
          <li v-if="!column.items.length" class="finder__empty" role="presentation">
            {{ emptyText }}
          </li>
        </ul>
      </section>
      <slot name="trailing" />
    </div>
  </div>
</template>

<style scoped>
.finder {
  display: flex;
  min-width: 0;
  min-height: 0;
  height: 100%;
}
.finder.is-disabled {
  opacity: 0.6;
}
.finder__scroller {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
}
.finder__column {
  flex: 0 0 var(--finder-column-width, 220px);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  border-right: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
}
.finder__header {
  padding: 6px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.finder__list {
  flex: 1;
  margin: 0;
  padding: 4px 0;
  list-style: none;
  outline: none;
}
.finder__item {
  display: flex;
  align-items: center;
  gap: 6px;
  height: var(--finder-row-height, 30px);
  margin: 0 4px;
  padding: 0 6px;
  border-radius: 4px;
  color: var(--el-text-color-regular);
  font-size: 13px;
  user-select: none;
  cursor: default;
}
.finder__item:hover {
  background: var(--el-fill-color-light);
}
.finder__item:focus-visible {
  outline: 2px solid var(--el-color-primary-light-5);
  outline-offset: -2px;
}
.finder__item.is-selected,
.finder__item.is-selected:hover {
  background: var(--el-color-primary);
  color: #fff;
}
.finder__item.is-disabled {
  opacity: 0.45;
}
.finder__glyph {
  display: flex;
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  align-items: center;
  justify-content: center;
}
.finder__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.finder__chevron {
  flex: 0 0 12px;
  width: 12px;
  height: 12px;
  opacity: 0.45;
}
.finder__item.is-selected .finder__chevron {
  opacity: 0.85;
}
.finder__empty {
  padding: 8px;
  color: var(--el-text-color-placeholder);
  font-size: 12px;
}
</style>
