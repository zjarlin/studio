<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BuiIcon from './BuiIcon.vue'
import { ArrowRight } from '../icons'

interface TreeNode {
  value?: unknown
  id?: unknown
  label?: string
  children?: TreeNode[]
  disabled?: boolean
  [key: string]: unknown
}

const props = withDefaults(defineProps<{
  modelValue?: string | number | boolean | null | object
  data?: TreeNode[]
  props?: Record<string, string>
  disabled?: boolean
  filterable?: boolean
  checkStrictly?: boolean
  defaultExpandAll?: boolean
  renderAfterExpand?: boolean
  placeholder?: string
  ariaLabel?: string
  clearable?: boolean
}>(), {
  modelValue: '',
  data: () => [],
  props: () => ({ value: 'value', label: 'label', children: 'children', disabled: 'disabled' }),
  disabled: false,
  filterable: false,
  checkStrictly: false,
  defaultExpandAll: false,
  renderAfterExpand: false,
  placeholder: '请选择',
  clearable: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: unknown]
  change: [value: unknown]
}>()

const valueKey = computed(() => props.props.value ?? 'value')
const labelKey = computed(() => props.props.label ?? 'label')
const childrenKey = computed(() => props.props.children ?? 'children')
const disabledKey = computed(() => props.props.disabled ?? 'disabled')

const open = ref(false)
const keyword = ref('')
const expanded = ref<Set<unknown>>(new Set())
const root = ref<HTMLElement>()
const trigger = ref<HTMLElement>()
const panel = ref<HTMLElement>()
const panelStyle = ref<Record<string, string>>({})

function keyOf(node: TreeNode) { return node[valueKey.value] ?? node.value ?? node.id }

function flatten(nodes: TreeNode[], depth = 0): Array<{ node: TreeNode; depth: number }> {
  const rows: Array<{ node: TreeNode; depth: number }> = []
  for (const node of nodes) {
    rows.push({ node, depth })
    const children = node[childrenKey.value] as TreeNode[] | undefined
    if (children?.length) rows.push(...flatten(children, depth + 1))
  }
  return rows
}

const rows = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  const all = flatten(props.data)
  // 筛选时整棵命中树都摊开：命中父级或其后代都保留，而不是只留名字含关键词的那一行。
  const matches = query
    ? all.filter(({ node }) => {
        const label = String(node[labelKey.value] ?? '').toLowerCase()
        if (label.includes(query)) return true
        const subtree: TreeNode[] = []
        const collect = (item: TreeNode) => {
          for (const child of (item[childrenKey.value] as TreeNode[] | undefined) ?? []) {
            subtree.push(child)
            collect(child)
          }
        }
        collect(node)
        return subtree.some((child) => String(child[labelKey.value] ?? '').toLowerCase().includes(query))
      })
    : all
  const visible: Array<{ node: TreeNode; depth: number }> = []
  for (const row of matches) {
    if (row.depth === 0 || props.defaultExpandAll || query) { visible.push(row); continue }
    // 子节点仅在父级展开时出现；筛选时整棵命中树都摊开。
    const parent = all.slice(0, all.indexOf(row)).reverse().find((item) => item.depth === row.depth - 1)
    if (parent && expanded.value.has(keyOf(parent.node))) visible.push(row)
  }
  return visible
})

const selectedLabel = computed(() => {
  const match = flatten(props.data).find(({ node }) => keyOf(node) === props.modelValue)
  return match ? String(match.node[labelKey.value] ?? '') : ''
})

function toggle(node: TreeNode) {
  const key = keyOf(node)
  if (expanded.value.has(key)) expanded.value.delete(key)
  else expanded.value.add(key)
  expanded.value = new Set(expanded.value)
}

function select(node: TreeNode) {
  if (node[disabledKey.value]) return
  emit('update:modelValue', keyOf(node))
  emit('change', keyOf(node))
  open.value = false
}

function clear() {
  emit('update:modelValue', '')
  emit('change', '')
  open.value = false
}

function position() {
  const rect = trigger.value?.getBoundingClientRect()
  if (!rect) return
  const gap = 4
  const panelRect = panel.value?.getBoundingClientRect()
  const width = Math.max(rect.width, panelRect?.width || 0)
  const height = panelRect?.height || 260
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

watch(open, (opened) => {
  if (!opened) {
    keyword.value = ''
    return
  }
  position()
  void nextTick(() => {
    position()
    void nextTick(position)
  })
})

watch(keyword, () => {
  if (open.value) void nextTick(position)
})

function close() {
  open.value = false
  keyword.value = ''
}

/** 点面板/输入框不应算作失焦：失焦只收起，等下一条 pointerdown 落到面板外再收起。 */
function onDocumentPointerDown(event: PointerEvent) {
  if (!open.value) return
  const target = event.target
  if (!(target instanceof Node)) return
  if (trigger.value?.contains(target) || panel.value?.contains(target)) return
  close()
}

function onDocumentKeyDown(event: KeyboardEvent) {
  if (open.value && event.key === 'Escape') close()
}

function onScroll(event: Event) {
  if (!open.value) return
  if (event.target instanceof Node && panel.value?.contains(event.target)) return
  close()
}

function onResize() {
  if (open.value) position()
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeyDown)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeyDown)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div ref="root" class="bui-tree-select" :class="{ 'is-open': open }">
    <div ref="trigger" class="bui-tree-select__trigger" :class="{ 'is-disabled': disabled }"
      tabindex="0" :aria-label="ariaLabel || placeholder" :aria-expanded="open" role="combobox"
      @click="!disabled && (open = !open)" @keydown.esc="close" @keydown.enter.prevent="!disabled && (open = !open)">
      <span class="bui-tree-select__value" :class="{ 'is-placeholder': !selectedLabel }">
        {{ selectedLabel || placeholder }}
      </span>
      <button v-if="clearable && selectedLabel && !disabled" type="button" class="bui-tree-select__clear"
        aria-label="清除" @click.stop="clear">×</button>
      <BuiIcon class="bui-tree-select__arrow" :class="{ 'is-open': open }"><ArrowRight /></BuiIcon>
    </div>
    <Teleport to="body">
      <div v-if="open" ref="panel" class="bui-tree-select__panel" :style="panelStyle" role="tree">
        <input v-if="filterable" v-model="keyword" class="bui-tree-select__filter" type="text"
          :placeholder="placeholder" aria-label="筛选" @click.stop />
        <div v-for="row in rows" :key="String(keyOf(row.node))" class="bui-tree-select__row"
          :class="{ 'is-selected': keyOf(row.node) === modelValue, 'is-disabled': row.node[disabledKey] === true }"
          :style="{ paddingLeft: `${8 + row.depth * 16}px` }" role="treeitem"
          :aria-selected="keyOf(row.node) === modelValue" @click.stop="select(row.node)">
          <BuiIcon v-if="(row.node[childrenKey] as TreeNode[] | undefined)?.length" class="bui-tree-select__toggle"
            :class="{ 'is-open': expanded.has(keyOf(row.node)) }" @click.stop="toggle(row.node)">
            <ArrowRight />
          </BuiIcon>
          <span v-else class="bui-tree-select__spacer" />
          <slot :data="row.node">{{ row.node[labelKey] ?? row.node.label }}</slot>
        </div>
      </div>
    </Teleport>
  </div>
</template>
