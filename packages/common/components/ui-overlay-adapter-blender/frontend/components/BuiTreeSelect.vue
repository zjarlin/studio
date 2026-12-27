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
  <div ref="focus" class="relative box-border flex items-center gap-4px min-h-[var(--bui-control-h)] px-8px border-1px border-solid border-[var(--bui-border)] rounded-[var(--bui-radius)] bg-[var(--bui-widget)] text-[var(--bui-text)] text-12px cursor-pointer focus-visible:border-[var(--bui-accent)] focus-visible:outline-none" :class="[open ? 'border-[var(--bui-accent)] outline-none' : '', disabled ? 'opacity-50 cursor-not-allowed' : '']" tabindex="0"
    :aria-label="ariaLabel || placeholder" :aria-expanded="open" role="combobox"
    @click="!disabled && (open = !open)" @keydown.esc="close" @keydown.enter.prevent="!disabled && (open = !open)">
    <span class="flex-[1_1_auto] min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" :class="!selectedLabel ? 'text-[var(--bui-faint)]' : ''">
      {{ selectedLabel || placeholder }}
    </span>
    <BuiIcon class="flex-none [transform:rotate(90deg)] [transition:transform_.15s]" :class="open ? '[transform:rotate(270deg)]' : ''"><ArrowRight /></BuiIcon>
    <div v-if="open" class="absolute top-[calc(100%+4px)] left-0 z-3400 min-w-full max-h-300px overflow-auto p-4px border-1px border-solid border-[var(--bui-border)] rounded-[var(--bui-radius)] bg-[var(--bui-region)] [box-shadow:var(--bui-shadow)]" role="tree">
      <input v-if="filterable" v-model="keyword" class="box-border w-full h-[var(--bui-control-h-sm)] mb-4px px-6px border-1px border-solid border-[var(--bui-border)] rounded-3px bg-[var(--bui-widget)] text-[var(--bui-text)] [font:12px_var(--bui-font)]" type="text"
        :placeholder="placeholder" aria-label="筛选" @click.stop />
      <div v-for="row in rows" :key="String(keyOf(row.node))" class="flex items-center gap-4px min-h-[var(--bui-control-h-sm)] px-6px py-2px rounded-3px text-[var(--bui-text)] text-12px whitespace-nowrap cursor-pointer hover:bg-[var(--bui-widget-hover)]"
        :class="[row.node[disabledKey] ? 'opacity-55 cursor-not-allowed' : '', keyOf(row.node) === modelValue ? 'bg-[var(--bui-widget-selected)] text-[var(--bui-text-strong)]' : '']"
        :style="{ paddingLeft: `${8 + row.depth * 16}px` }" role="treeitem"
        :aria-selected="keyOf(row.node) === modelValue" @click.stop="select(row.node)">
        <BuiIcon v-if="(row.node[childrenKey] as TreeNode[] | undefined)?.length" class="flex-none [transition:transform_.15s]"
          :class="expanded.has(keyOf(row.node)) ? '[transform:rotate(90deg)]' : ''" @click.stop="toggle(row.node)">
          <ArrowRight />
        </BuiIcon>
        <span v-else class="flex-none w-1em" />
        <slot :data="row.node">{{ row.node[labelKey] ?? row.node.label }}</slot>
      </div>
    </div>
  </div>
</template>
