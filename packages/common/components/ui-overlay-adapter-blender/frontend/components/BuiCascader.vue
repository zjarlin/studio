<script setup lang="ts">
/**
 * BUI 级联选择器：输入框触发，弹层按层级逐列展开。
 *
 * 弹层必须 Teleport 到 body 并用 position: fixed 定位：对话框正文与滚动容器带
 * `overflow: auto/hidden`，留在原地会被裁掉下一列。定位按触发元素视口坐标算，
 * 上下空间不够时翻到上方，滚出视口或窗口缩放时收起/重排。
 *
 * 字段映射与行为全部由 `props` 驱动：
 * - `emitPath` 默认 true（值是路径数组）；false 时只回传末级值。
 * - `checkStrictly` 允许选中任意层级；false 时父级只负责展开。
 * - `expandTrigger` 支持 `click` 与 `hover`。
 * - 默认插槽接收 `{ data }`，供调用方在选项里渲染图标等自定义内容。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'

interface CascadeNode {
  label?: string
  value?: unknown
  children?: CascadeNode[]
  disabled?: boolean
  [key: string]: unknown
}

interface CascadeRow {
  key: string
  node: CascadeNode
  pathNodes: CascadeNode[]
  label: string
  disabled: boolean
  selected: boolean
}

const props = withDefaults(defineProps<{
  modelValue?: unknown
  options?: CascadeNode[]
  props?: Record<string, unknown>
  placeholder?: string
  disabled?: boolean
  clearable?: boolean
  filterable?: boolean
  separator?: string
  showAllLevels?: boolean
  ariaLabel?: string
  popperClass?: string | string[]
}>(), {
  modelValue: undefined,
  options: () => [],
  props: () => ({}),
  placeholder: '请选择',
  disabled: false,
  clearable: true,
  filterable: false,
  separator: ' / ',
  showAllLevels: true,
  ariaLabel: '',
  popperClass: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: unknown]
  change: [value: unknown]
  clear: []
  'visible-change': [visible: boolean]
}>()

const valueKey = computed(() => String(props.props.value ?? 'value'))
const labelKey = computed(() => String(props.props.label ?? 'label'))
const childrenKey = computed(() => String(props.props.children ?? 'children'))
const disabledKey = computed(() => String(props.props.disabled ?? 'disabled'))
const leafKey = computed(() => String(props.props.leaf ?? 'leaf'))
const emitPath = computed(() => props.props.emitPath !== false)
const checkStrictly = computed(() => props.props.checkStrictly === true)
const expandTrigger = computed(() => (props.props.expandTrigger === 'hover' ? 'hover' : 'click'))

const root = ref<HTMLElement>()
const trigger = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const filterInput = ref<HTMLInputElement>()
const open = ref(false)
const keyword = ref('')
/** 已展开的节点链：expanded[level] 所在列的下一级作为第 level + 1 列渲染。 */
const expanded = shallowRef<CascadeNode[]>([])
const panelStyle = ref<Record<string, string>>({})

/** 事件目标是否落在级联弹层内（面板已 Teleport 到 body，不随组件原位）。 */
function insidePanel(target: EventTarget | null): boolean {
  if (!(target instanceof Node) || !panel.value) return false
  return panel.value.contains(target)
}

function valueOf(node: CascadeNode): unknown {
  return node[valueKey.value]
}

function labelOf(node: CascadeNode): string {
  return String(node[labelKey.value] ?? valueOf(node) ?? '')
}

function disabledOf(node: CascadeNode): boolean {
  return node[disabledKey.value] === true
}

function childrenOf(node: CascadeNode): CascadeNode[] {
  if (node[leafKey.value] === true) return []
  const children = node[childrenKey.value]
  return Array.isArray(children) ? children as CascadeNode[] : []
}

function findPath(nodes: CascadeNode[], match: (node: CascadeNode) => boolean): CascadeNode[] | null {
  for (const node of nodes) {
    if (match(node)) return [node]
    const found = findPath(childrenOf(node), match)
    if (found) return [node, ...found]
  }
  return null
}

/** 当前值对应的节点链：数组按层级逐段匹配，标量按末级值深搜。 */
const selectedPathNodes = computed<CascadeNode[]>(() => {
  const value = props.modelValue
  if (Array.isArray(value)) {
    if (!value.length) return []
    let nodes = props.options
    const path: CascadeNode[] = []
    for (const part of value) {
      const match = nodes.find((node) => valueOf(node) === part)
      if (!match) return []
      path.push(match)
      nodes = childrenOf(match)
    }
    return path
  }
  if (value === undefined || value === null || value === '') return []
  return findPath(props.options, (node) => valueOf(node) === value) ?? []
})

const hasValue = computed(() => {
  const value = props.modelValue
  return Array.isArray(value)
    ? value.length > 0
    : value !== undefined && value !== null && value !== ''
})

const displayText = computed(() => {
  const path = selectedPathNodes.value
  if (!path.length) return ''
  const labels = path.map((node) => labelOf(node))
  return props.showAllLevels ? labels.join(props.separator) : labels.at(-1) ?? ''
})

function isSelected(node: CascadeNode): boolean {
  return selectedPathNodes.value.includes(node)
}

const columns = computed<CascadeNode[][]>(() => {
  const result: CascadeNode[][] = [props.options]
  let current = props.options
  for (const node of expanded.value) {
    if (!current.includes(node)) break
    const children = childrenOf(node)
    if (!children.length) break
    result.push(children)
    current = children
  }
  return result
})

const filteredRows = computed<CascadeRow[]>(() => {
  const query = keyword.value.trim().toLowerCase()
  if (!query) return []
  const rows: CascadeRow[] = []
  const walk = (nodes: CascadeNode[], ancestors: CascadeNode[]) => {
    for (const node of nodes) {
      const pathNodes = [...ancestors, node]
      const children = childrenOf(node)
      const selectable = checkStrictly.value || children.length === 0
      const label = pathNodes.map((item) => labelOf(item)).join(props.separator)
      if (selectable && label.toLowerCase().includes(query)) {
        rows.push({
          key: JSON.stringify(pathNodes.map((item) => valueOf(item))),
          node,
          pathNodes,
          label,
          disabled: disabledOf(node),
          selected: isSelected(node),
        })
      }
      if (children.length) walk(children, pathNodes)
    }
  }
  walk(props.options, [])
  return rows
})

function position() {
  const rect = trigger.value?.getBoundingClientRect()
  if (!rect) return
  const gap = 4
  const panelRect = panel.value?.getBoundingClientRect()
  const width = panelRect?.width || Math.max(rect.width, 180)
  const height = panelRect?.height || 240
  const belowSpace = window.innerHeight - rect.bottom - gap - 4
  const aboveSpace = rect.top - gap - 4
  const below = belowSpace >= height || belowSpace >= aboveSpace
  const left = Math.max(4, Math.min(rect.left, window.innerWidth - width - 4))
  const top = below ? rect.bottom + gap : Math.max(4, rect.top - gap - height)
  panelStyle.value = {
    position: 'fixed',
    left: `${left}px`,
    top: `${Math.max(4, top)}px`,
    zIndex: '3600',
    minWidth: `${Math.max(rect.width, 160)}px`,
  }
}

/**
 * 把每一栏里选中的那一行滚进该栏视野。
 *
 * 列逐栏纵向滚动：选中路径很深时，列渲染后默认停在顶部，用户看不到当前选中项。
 * 本栏没有选中项时退回展开链上的活动行（正在下钻的那一行）。
 */
function revealSelected() {
  const host = panel.value
  if (!host) return
  host.querySelectorAll<HTMLElement>('.bui-cascader__column').forEach((column, level) => {
    const target =
      column.querySelector<HTMLElement>('.bui-cascader__option.is-selected') ??
      (expanded.value[level] ? column.querySelector<HTMLElement>('.bui-cascader__option.is-active') : null)
    if (!target) return
    // 用视口坐标：栏有 padding，offsetTop 与 scrollTop 不在同一基准上。
    const columnRect = column.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    if (targetRect.top < columnRect.top) column.scrollTop -= columnRect.top - targetRect.top
    else if (targetRect.bottom > columnRect.bottom) column.scrollTop += targetRect.bottom - columnRect.bottom
  })
}

function openPanel() {
  if (props.disabled || open.value) return
  keyword.value = ''
  expanded.value = selectedPathNodes.value.filter((node) => childrenOf(node).length > 0)
  position()
  open.value = true
  emit('visible-change', true)
  void nextTick(() => {
    position()
    revealSelected()
    void nextTick(() => {
      position()
      revealSelected()
    })
    filterInput.value?.focus()
  })
}

function closePanel() {
  if (!open.value) return
  open.value = false
  keyword.value = ''
  emit('visible-change', false)
}

function toggle() {
  if (props.disabled) return
  if (open.value) closePanel()
  else openPanel()
}

function expand(node: CascadeNode, level: number) {
  if (disabledOf(node) || !childrenOf(node).length) return
  expanded.value = expanded.value[level] === node
    ? expanded.value.slice(0, level)
    : [...expanded.value.slice(0, level), node]
  void nextTick(revealSelected)
}

function hover(node: CascadeNode, level: number) {
  if (expandTrigger.value !== 'hover' || disabledOf(node) || !childrenOf(node).length) return
  if (expanded.value[level] === node) return
  expanded.value = [...expanded.value.slice(0, level), node]
  void nextTick(revealSelected)
}

/** 搜索结果直接选中：它可能是带子级的父级，选中后收起弹层即可（不会再展开子级）。 */
function pickRow(row: CascadeRow) {
  if (row.disabled) return
  select(row.node, row.pathNodes)
}

function select(node: CascadeNode, pathNodes: CascadeNode[]) {
  if (disabledOf(node)) return
  const path = pathNodes.map((item) => valueOf(item))
  const value = emitPath.value ? path : valueOf(node)
  emit('update:modelValue', value)
  emit('change', value)
  closePanel()
}

/**
 * 已展开一栏后，点同一行的子节点进入下一级；再点一次父节点收回下一级。
 *
 * `checkStrictly` 的意义是「父级也能当值」：点击父级要选中它，但**不能关掉弹层**，
 * 否则用户选错一层就只能重开、从头再钻一遍（「返回上级」消失的根因）。
 * 于是点击父级 = 选中 + 保持展开；点它右边的小箭头 = 收起 / 展开子级。
 */
function onOptionClick(node: CascadeNode, level: number) {
  if (disabledOf(node)) return
  const hasChildren = childrenOf(node).length > 0
  if (hasChildren && !checkStrictly.value) {
    expand(node, level)
    return
  }
  const pathNodes = [...expanded.value.slice(0, level), node]
  const path = pathNodes.map((item) => valueOf(item))
  const value = emitPath.value ? path : valueOf(node)
  emit('update:modelValue', value)
  emit('change', value)
  keyword.value = ''
  if (hasChildren) {
    // 点父级：选中它并展开它的子级；再点一次同一个父级把子级收回（返回上一级）。
    const next = expanded.value.slice(0, level)
    if (expanded.value[level] !== node) next.push(node)
    expanded.value = next
    void nextTick(() => {
      position()
      revealSelected()
    })
    return
  }
  closePanel()
}

function clear() {
  const next = emitPath.value ? [] : ''
  emit('update:modelValue', next)
  emit('change', next)
  emit('clear')
  closePanel()
}

function onPointer(event: PointerEvent) {
  if (!open.value) return
  const target = event.target
  if (!(target instanceof Node)) return
  if (trigger.value?.contains(target) || panel.value?.contains(target)) return
  closePanel()
}

function onScroll(event: Event) {
  if (!open.value) return
  if (event.target instanceof Node && panel.value?.contains(event.target)) return
  closePanel()
}

function onResize() {
  if (open.value) position()
}

function onKeyDown(event: KeyboardEvent) {
  if (open.value && event.key === 'Escape') closePanel()
}

watch(keyword, () => {
  if (open.value) void nextTick(position)
})

// 值在面板打开期间被宿主改掉（如重置表单）：把新选中项滚进视野。
watch(
  () => props.modelValue,
  () => {
    if (open.value) void nextTick(revealSelected)
  },
)

onMounted(() => {
  document.addEventListener('pointerdown', onPointer)
  document.addEventListener('keydown', onKeyDown)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointer)
  document.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div ref="root" class="bui-cascader" :class="{ 'is-open': open }">
    <div ref="trigger" class="bui-cascader__trigger" :class="{ 'is-disabled': disabled }"
      tabindex="0" role="combobox" aria-haspopup="listbox" :aria-expanded="open"
      :aria-label="ariaLabel || placeholder"
      @click="toggle" @keydown.enter.prevent="toggle" @keydown.space.prevent="toggle"
      @keydown.down.prevent="openPanel" @keydown.esc="closePanel">
      <span class="bui-cascader__value" :class="{ 'is-placeholder': !displayText }">
        {{ displayText || placeholder }}
      </span>
      <button v-if="clearable && hasValue && !disabled" type="button" class="bui-cascader__clear"
        aria-label="清除" @click.stop="clear">×</button>
      <span class="bui-cascader__chevron" />
    </div>
    <Teleport to="body">
      <div v-if="open" ref="panel" class="bui-cascader__panel" :class="[popperClass]" :style="panelStyle"
        role="listbox" @keydown.esc.stop="closePanel">
        <input v-if="filterable" ref="filterInput" v-model="keyword" class="bui-cascader__filter" type="text"
          :placeholder="placeholder" aria-label="筛选" @click.stop />
        <div v-if="keyword.trim()" class="bui-cascader__list">
          <div v-for="row in filteredRows" :key="row.key" class="bui-cascader__option"
            :class="{ 'is-selected': row.selected, 'is-disabled': row.disabled }"
            role="option" :aria-selected="row.selected" @click="pickRow(row)">
            <span class="bui-cascader__label">{{ row.label }}</span>
          </div>
          <div v-if="!filteredRows.length" class="bui-cascader__empty">无匹配数据</div>
        </div>
        <div v-else class="bui-cascader__columns">
          <div v-for="(column, level) in columns" :key="level" class="bui-cascader__column" role="group">
            <div v-for="node in column" :key="String(valueOf(node))" class="bui-cascader__option"
              :class="{
                'is-selected': isSelected(node),
                'is-active': expanded[level] === node,
                'is-disabled': disabledOf(node),
              }"
              role="option" :aria-selected="isSelected(node)"
              @click="onOptionClick(node, level)" @mouseenter="hover(node, level)">
              <span class="bui-cascader__label"><slot :data="node">{{ labelOf(node) }}</slot></span>
              <span v-if="childrenOf(node).length" class="bui-cascader__arrow" aria-hidden="true"
                @click.stop="expand(node, level)">›</span>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
