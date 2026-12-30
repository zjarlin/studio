<!--
  分栏浏览（Finder 分栏视图）：点一栏里的条目，右边展开下一栏。

  为什么不是卡片矩阵：图元、画面、接口这类目录一多，网格只能靠滚动和搜索找东西，
  层级关系完全消失。分栏把「我在哪一层、旁边还有什么」一直摆在屏幕上，
  路径就是数据，宿主可以把它直接映射到 URL 或面包屑。

  组件只认 id / label / children；业务语义（图标、数量、右键菜单、新建入口）全部走插槽与事件。
-->
<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon } from '@zjarlin/ui-overlay'
import {
  FINDER_PAGE_SIZE,
  buildColumns,
  descendSelection,
  edgeSelection,
  isDeleteShortcut,
  isExpandable,
  moveSelection,
  pageOf,
  pageSlice,
  resolvePath,
  selectAt,
  upPath
} from './columns.mjs'
import type { FinderNode, FinderSlice } from './types'
import { computed, nextTick, ref, watch } from 'vue'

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
    /**
     * 列表还在加载：栏内显示 `loadingText` 而不是 `emptyText`。
     *
     * 加载态和「（空）」是两回事：数据没到货就画空目录，用户会以为清单是空的。
     */
    loading?: boolean
    /** 加载态文案；宿主传入已翻译文案。 */
    loadingText?: string
    /**
     * 每栏每页条数；`0` 关闭分页（一栏铺到底，靠纵向滚动）。
     *
     * 默认开：图元 579 条、模型 99 条时一栏就是几万像素高，栏底的分页条根本看不见，
     * 「我在这一层第几屏」也就无从判断。16 行在常见视口下刚好一屏放得下。
     */
    pageSize?: number
    /** 分页按钮的可访问名称；宿主传入已翻译文案（与 `emptyText` 同一条约定）。 */
    pagerPrevLabel?: string
    pagerNextLabel?: string
    /**
     * 「向上」按钮的可访问名称；省略时显示「返回上级」。
     *
     * 默认不显示：栏头由宿主渲染（`column-header` 插槽），宿主把「向上」放进自己的栏头
     * 与「+」同一行；Finder 不再另起一行工具栏。宿主不渲染栏头时才打开 `showUp`。
     */
    upLabel?: string
    /** 是否由 Finder 自己渲染「向上」按钮（放在独立的栏顶工具栏里）。默认关闭。 */
    showUp?: boolean
    disabled?: boolean
    rowBindings?: (node: FinderNode) => Record<string, unknown>
  }>(),
  {
    items: () => [],
    path: () => [],
    columnWidth: 220,
    label: '',
    emptyText: '',
    loading: false,
    loadingText: '加载中',
    pageSize: FINDER_PAGE_SIZE,
    pagerPrevLabel: '上一页',
    pagerNextLabel: '下一页',
    upLabel: '返回上级',
    showUp: false,
    disabled: false
  }
)
const emit = defineEmits<{
  'update:path': [path: string[]]
  /** 用户改变了选中项（鼠标或键盘）。 */
  select: [node: FinderNode, depth: number, path: string[]]
  /** 双击或 Enter：叶子项进入、目录项默认动作由宿主决定。 */
  open: [node: FinderNode, depth: number, path: string[]]
  /** Cmd+Delete（macOS）/ Delete（Windows）；确认与真正的删除由宿主处理。 */
  delete: [node: FinderNode, depth: number, path: string[]]
  contextmenu: [node: FinderNode, event: MouseEvent, depth: number]
}>()

const scroller = ref<HTMLElement>()
const innerPath = ref<string[]>([])
const columns = computed(() => buildColumns(props.items, innerPath.value))

/**
 * 每栏独立记忆页码（按 `depth`）。
 *
 * 不能用「一个全局页码」：上下两层同时分页时，翻第二栏不该把第一栏也翻走 ——
 * 分栏的语义是「每一列是独立的一屏列表」，和 Finder 原生的每栏独立滚动同构。
 * 换根节点（`items` 换了一份）时由下面的 watch 重置。
 */
const pages = ref<Record<number, number>>({})
const paging = computed(() => props.pageSize > 0)

/** 一栏的渲染数据：先按当前页切片，再交给模板。空栏不显示分页条。 */
const views = computed(() =>
  columns.value.map((column) => {
    if (!paging.value) {
      return { ...column, slice: null, rendered: column.items }
    }
    const slice = pageSlice(column.items, pages.value[column.depth] ?? 1, props.pageSize)
    return { ...column, slice, rendered: slice.items }
  })
)

function samePath(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

// 受控时以宿主的 path 为准：解析失败的尾段直接丢掉（元数据被删、换了数据源）。
watch(
  () => props.items,
  () => {
    innerPath.value = resolvePath(props.items, innerPath.value)
    // 换根（或条目来源变了）之后旧页码没有意义：翻到第 7 页再换一份清单，
    // 用户会看到一栏「第 7 / 1 页」的空列表。
    pages.value = {}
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
/**
 * 选中项换到别的页时先把那一页翻出来。
 *
 * 顺序不能反：本页没有目标条目时 DOM 里也没有它，`scrollIntoView` 只会静默什么都不做。
 * 这也是「宿主从右侧列表点进来」能定位到分栏的原因（图元库一栏 16 条、一共三十多页）。
 */
function followSelection() {
  if (!paging.value) return
  const next = { ...pages.value }
  let changed = false
  for (const column of columns.value) {
    const id = column.selectedId
    if (!id) continue
    const target = pageOf(column.items, id, props.pageSize)
    if (target > 0 && target !== next[column.depth]) {
      next[column.depth] = target
      changed = true
    }
  }
  if (changed) pages.value = next
}

watch(innerPath, async () => {
  followSelection()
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

/** 翻某一栏的页；越界由 `pageSlice` 收敛，这里只记请求值。 */
function goToPage(depth: number, page: number) {
  pages.value = { ...pages.value, [depth]: page }
}

/**
 * 回到上一级：截掉路径末段，让父栏成为最右可见的一栏。
 *
 * 分栏横向铺开，钻到深层后左侧父栏滚出了屏幕；这就是「回不去」的解药 ——
 * 和 Win 资源管理器的「向上」一个语义：上一级成为当前选中目录（它的子栏回到未选）。
 */
function goUp() {
  if (props.disabled) return
  const next = upPath(props.items, innerPath.value)
  if (samePath(next, innerPath.value)) return
  const depth = Math.max(0, next.length - 1)
  const node = columns.value[depth]?.items.find((item) => item.id === next[next.length - 1])
  innerPath.value = next
  emit('update:path', next)
  if (node) emit('select', node, depth, next)
  void focusColumn(depth)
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
  if (isDeleteShortcut(event)) {
    event.preventDefault()
    event.stopPropagation()
    emit('delete', node, depth, [...innerPath.value])
    return
  }
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      event.preventDefault()
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const currentIndex = column.items.findIndex((item) => item.id === node.id)
      // 走到本页第一条/最后一条继续按方向键时自动翻页：分栏一旦分页，
      // 「方向键到底就停住」会让用户以为这一层只有 16 条。
      if (paging.value && delta > 0 && currentIndex === column.items.length - 1) {
        const slice = pageSlice(column.items, pages.value[depth] ?? 1, props.pageSize)
        if (slice.page < slice.pageCount) {
          goToPage(depth, slice.page + 1)
          await nextTick()
          await applySelection(depth, column.items[currentIndex + 1]?.id ?? null)
          return
        }
      }
      if (paging.value && delta < 0 && currentIndex === 0) {
        const slice = pageSlice(column.items, pages.value[depth] ?? 1, props.pageSize)
        if (slice.page > 1) {
          goToPage(depth, slice.page - 1)
          await nextTick()
          await applySelection(depth, column.items[currentIndex - 1]?.id ?? null)
          return
        }
      }
      await applySelection(depth, moveSelection(column.items, node.id, delta))
      return
    }
    case 'Home':
    case 'End': {
      event.preventDefault()
      const id = edgeSelection(column.items, event.key === 'End' ? 'last' : 'first')
      if (paging.value && id) {
        // End 落在最后一页、Home 落在第一页：分页之后「列表末尾」在别的页上。
        pages.value = { ...pages.value, [depth]: pageOf(column.items, id, props.pageSize) }
        await nextTick()
      }
      await applySelection(depth, id)
      return
    }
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
    case 'Backspace':
      // Win 资源管理器习惯：Backspace 回上一级。
      if (depth === 0) return
      event.preventDefault()
      goUp()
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

defineExpose({ focusFirst, selectedPath: innerPath, goUp })
</script>

<template>
  <div
    class="finder"
    :class="{ 'is-disabled': disabled }"
    :style="{ '--finder-column-width': `${columnWidth}px` }"
  >
    <!-- 「向上」占独立一行：不压首行条目，钻到深层时也固定在栏顶。 -->
    <div v-if="showUp && !$slots['column-header']" class="finder__toolbar">
      <button
        type="button"
        class="finder__up"
        :disabled="disabled || !innerPath.length"
        :aria-label="upLabel"
        :title="upLabel"
        data-finder-up
        @click="goUp"
      >
        <Icon name="ep:arrow-up" />
      </button>
    </div>
    <div ref="scroller" class="finder__scroller">
      <section
        v-for="column in views"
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
            v-for="(node, index) in column.rendered"
            :key="node.id"
            v-bind="rowBindings?.(node)"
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
            @contextmenu.stop.prevent="onContextMenu($event, column.depth, node)"
            @keydown="onKeydown($event, column.depth, node)"
          >
            <span class="finder__glyph">
              <slot name="icon" :node="node" :has-children="expandable(node)">
                <UiIcon>
                  <Icon name="ep:folder" v-if="expandable(node)" />
                  <Icon name="ep:document" v-else />
                </UiIcon>
              </slot>
            </span>
            <span class="finder__label">{{ node.label }}</span>
            <slot name="badge" :node="node" />
            <UiIcon v-if="expandable(node)" class="finder__chevron">
              <Icon name="ep:arrow-right" />
            </UiIcon>
          </li>
          <li
            v-if="loading"
            class="finder__empty finder__empty--loading"
            role="status"
            aria-busy="true"
          >
            <span class="finder__spinner" aria-hidden="true" />
            <span>{{ loadingText }}</span>
          </li>
          <li v-else-if="!column.items.length && !loading" class="finder__empty" role="presentation">
            {{ emptyText }}
          </li>
          <!-- 筛选后条目可能一页都放不下：那是「没有匹配」，不是「空目录」，两句要分开。 -->
          <li
            v-else-if="!column.rendered.length"
            class="finder__empty"
            role="presentation"
            data-paged-out
          >
            {{ emptyText }}
          </li>
        </ul>
        <!--
          分页条常驻栏底：分栏一旦分页，「这一层有多少、我在第几屏」必须一直可见。
          只画「上一页 / 第几页 / 下一页」三个元素：一栏最窄 220px，UiPagination
          的完整版（页码按钮 + 跳页 + 条数选择）在这一格里会折成两行。
        -->
        <footer v-if="column.slice && column.slice.pageCount > 1" class="finder__pager">
          <button
            type="button"
            class="finder__pager-step"
            :disabled="column.slice.page <= 1"
            :aria-label="pagerPrevLabel"
            data-pager="prev"
            @click="goToPage(column.depth, column.slice.page - 1)"
          >
            ‹
          </button>
          <span class="finder__pager-status">
            {{ column.slice.page }} / {{ column.slice.pageCount }}
            <small>{{ column.slice.start }}–{{ column.slice.end }}</small>
          </span>
          <button
            type="button"
            class="finder__pager-step"
            :disabled="column.slice.page >= column.slice.pageCount"
            :aria-label="pagerNextLabel"
            data-pager="next"
            @click="goToPage(column.depth, column.slice.page + 1)"
          >
            ›
          </button>
        </footer>
      </section>
      <slot name="trailing" />
    </div>
  </div>
</template>

<style scoped>
/* 纵向栈：可选工具栏 + 横向分栏滚动区。`finder__columns` 必须保持 row，
   否则列会被压成一列、横向滚动失效，整个分栏看起来像一坨错乱的竖条。 */
.finder {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
}
/* 宿主渲染了栏头（`column-header` 插槽）时不会显示这一行，避免双栏头。 */
.finder__toolbar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.finder.is-disabled {
  opacity: 0.6;
}
.finder__scroller {
  position: relative;
  display: flex;
  flex-direction: row;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
}
/* 「向上」按钮在 `finder__toolbar` 里固定于栏顶，不随列横向滚动，也不遮挡条目。 */
.finder__up {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}
.finder__up:hover:not(:disabled) {
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
}
.finder__up:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
/* 栏本身不滚动、由列表滚动：分页条和栏顶标题都在这层里，若整栏滚动，
   窗口一矮（900px 视口下每栏 663px 够用，768px 只剩 531px 就不够了）分页条会被
   内容顶到看不见的地方——而它正是「这一层还有没有下一页」的唯一提示。 */
.finder__column {
  flex: 0 0 var(--finder-column-width, 220px);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  border-right: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
}
.finder__header {
  padding: 6px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.finder__list {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding: 4px 0;
  overflow-y: auto;
  overflow-x: hidden;
  list-style: none;
  outline: none;
}
/* 栏底分页条与栏顶标题同一条视觉通道；不参与滚动，翻页永远够得着。 */
.finder__pager {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 2px 4px;
  border-top: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.finder__pager-step {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.finder__pager-step:hover:not(:disabled) {
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
}
.finder__pager-step:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.finder__pager-status {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  white-space: nowrap;
}
.finder__pager-status small {
  color: var(--el-text-color-placeholder);
  font-size: 10px;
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
/* 加载态与空态同一位：栏内占剩余高度居中，不额外拉出一条独立区块。 */
.finder__empty--loading {
  display: flex;
  flex: 1 1 auto;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 0;
}
.finder__spinner {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  border: 2px solid var(--el-border-color-lighter);
  border-top-color: var(--el-color-primary);
  border-radius: 50%;
  animation: finder-spin 0.8s linear infinite;
}
@keyframes finder-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
