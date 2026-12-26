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
const focus = ref<HTMLElement>()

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
  const matches = query
    ? all.filter(({ node }) => String(node[labelKey.value] ?? '').toLowerCase().includes(query))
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
  if (node[disabledKey.value] && !props.checkStrictly) return
  if (node[disabledKey.value]) return
  emit('update:modelValue', keyOf(node))
  emit('change', keyOf(node))
  open.value = false
}

watch(open, (opened) => {
  if (!opened) keyword.value = ''
})

function close() {
  open.value = false
  keyword.value = ''
}

/** 点面板/输入框不应算作失焦：失焦只收起，等下一条 pointerdown 落到面板外再收起。 */
function onDocumentPointerDown(event: PointerEvent) {
  if (!open.value) return
  const root = focus.value
  if (root && event.target instanceof Node && root.contains(event.target)) return
  close()
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown, true))
</script>

<template>
  <div ref="focus" class="bui-tree-select" :class="{ 'is-open': open, 'is-disabled': disabled }" tabindex="0"
    :aria-label="ariaLabel || placeholder" :aria-expanded="open" role="combobox"
    @click="!disabled && (open = !open)" @keydown.esc="close" @keydown.enter.prevent="!disabled && (open = !open)">
    <span class="bui-tree-select__value" :class="{ 'is-placeholder': !selectedLabel }">
      {{ selectedLabel || placeholder }}
    </span>
    <BuiIcon class="bui-tree-select__arrow" :class="{ 'is-open': open }"><ArrowRight /></BuiIcon>
    <div v-if="open" class="bui-tree-select__panel" role="tree">
      <input v-if="filterable" v-model="keyword" class="bui-tree-select__filter" type="text"
        :placeholder="placeholder" aria-label="筛选" @click.stop />
      <div v-for="row in rows" :key="String(keyOf(row.node))" class="bui-tree-select__row"
        :class="{ 'is-disabled': row.node[disabledKey], 'is-selected': keyOf(row.node) === modelValue }"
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
  </div>
</template>

<style scoped>
.bui-tree-select { position: relative; box-sizing: border-box; display: flex; align-items: center; gap: 4px; min-height: var(--bui-control-h); padding: 0 8px; border: 1px solid var(--bui-border); border-radius: var(--bui-radius); background: var(--bui-widget); color: var(--bui-text); font-size: 12px; cursor: pointer; }
.bui-tree-select.is-open, .bui-tree-select:focus-visible { border-color: var(--bui-accent); outline: none; }
.bui-tree-select.is-disabled { opacity: .5; cursor: not-allowed; }
.bui-tree-select__value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bui-tree-select__value.is-placeholder { color: var(--bui-faint); }
.bui-tree-select__arrow { flex: none; transform: rotate(90deg); transition: transform .15s; }
.bui-tree-select__arrow.is-open { transform: rotate(270deg); }
.bui-tree-select__panel { position: absolute; top: calc(100% + 4px); left: 0; z-index: 3400; min-width: 100%; max-height: 300px; overflow: auto; padding: 4px; border: 1px solid var(--bui-border); border-radius: var(--bui-radius); background: var(--bui-region); box-shadow: var(--bui-shadow); }
.bui-tree-select__filter { box-sizing: border-box; width: 100%; height: var(--bui-control-h-sm); margin-bottom: 4px; padding: 0 6px; border: 1px solid var(--bui-border); border-radius: 3px; background: var(--bui-widget); color: var(--bui-text); font: 12px var(--bui-font); }
.bui-tree-select__row { display: flex; align-items: center; gap: 4px; min-height: var(--bui-control-h-sm); padding: 2px 6px; border-radius: 3px; color: var(--bui-text); font-size: 12px; white-space: nowrap; cursor: pointer; }
.bui-tree-select__row:hover { background: var(--bui-widget-hover); }
.bui-tree-select__row.is-selected { background: var(--bui-widget-selected); color: var(--bui-text-strong); }
.bui-tree-select__row.is-disabled { opacity: .55; cursor: not-allowed; }
.bui-tree-select__toggle { flex: none; transition: transform .15s; }
.bui-tree-select__toggle.is-open { transform: rotate(90deg); }
.bui-tree-select__spacer { flex: none; width: 1em; }
</style>
