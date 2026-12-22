<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { LowCodeResourceSummary, LowCodeRow, LowCodeService } from '@zjarlin/plugin-sdk/frontend'
import DataTable from './DataTable.vue'
import { loadAllResourcePages } from './page-loader.ts'

type TreeConfig = { resource: string; labelProp?: string; valueProp?: string; parentProp?: string; title?: string }
type Descriptor = {
  code: string
  title: string
  page: {
    type: string
    title: string
    readOnly?: boolean
    tree?: TreeConfig
    table?: { resource?: string; linkProp?: string }
  }
}

const props = defineProps<{ descriptor: Descriptor; service?: LowCodeService; auth?: unknown }>()

type TreeNode = { value: string; label: string; children: TreeNode[]; raw: LowCodeRow }

const treeRows = ref<LowCodeRow[]>([])
const treeLoading = ref(true)
const treeError = ref('')
const treeFilter = ref('')
const selected = ref('')
const selectedLabel = ref('全部')
const tableResource = ref<LowCodeResourceSummary>()
const tableLoading = ref(true)

const treeConfig = computed(() => props.descriptor.page.tree ?? { resource: '' })
const tableResourceCode = computed(() => props.descriptor.page.table?.resource ?? props.descriptor.code)
const linkProp = computed(() => props.descriptor.page.table?.linkProp ?? 'departmentId')

function buildTree(rows: LowCodeRow[], labelProp: string, valueProp: string, parentProp: string): TreeNode[] {
  const map = new Map<string, TreeNode>()
  for (const row of rows) {
    const value = row[valueProp]
    if (value === undefined || value === null || value === '') continue
    map.set(String(value), {
      value: String(value),
      label: String(row[labelProp] ?? value),
      children: [],
      raw: row,
    })
  }
  const roots: TreeNode[] = []
  for (const node of map.values()) {
    const parent = node.raw[parentProp]
    const parentNode = parent === undefined || parent === null ? undefined : map.get(String(parent))
    if (parentNode && parentNode.value !== node.value) parentNode.children.push(node)
    else roots.push(node)
  }
  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => Number(a.raw.sort ?? 0) - Number(b.raw.sort ?? 0) || a.label.localeCompare(b.label, 'zh-CN'))
    for (const node of nodes) sortNodes(node.children)
  }
  sortNodes(roots)
  return roots
}

const tree = computed(() => buildTree(
  treeRows.value,
  treeConfig.value.labelProp ?? 'name',
  treeConfig.value.valueProp ?? 'id',
  treeConfig.value.parentProp ?? 'parentId',
))

const filteredTree = computed(() => {
  const keyword = treeFilter.value.trim().toLowerCase()
  if (!keyword) return tree.value
  const filterNodes = (nodes: TreeNode[]): TreeNode[] => nodes.flatMap(node => {
    const children = filterNodes(node.children)
    if (node.label.toLowerCase().includes(keyword) || children.length) return [{ ...node, children }]
    return []
  })
  return filterNodes(tree.value)
})

const fixedQuery = computed<Record<string, string>>(() => selected.value ? { [linkProp.value]: selected.value } : {})

async function loadTree() {
  treeLoading.value = true
  treeError.value = ''
  try {
    if (!props.service || !treeConfig.value.resource) throw Error('未配置左树资源')
    const resource = props.service.get(treeConfig.value.resource)
    treeRows.value = await loadAllResourcePages((pageNo, pageSize) => resource.list({ pageNo, pageSize }))
  } catch (cause) {
    treeError.value = `部门树加载失败：${cause instanceof Error ? cause.message : String(cause)}`
    treeRows.value = []
  } finally {
    treeLoading.value = false
  }
}

async function loadTableMeta() {
  tableLoading.value = true
  try {
    const meta = await props.service?.metadata(tableResourceCode.value)
    if (!meta) throw Error('右表资源元数据不存在')
    tableResource.value = meta
  } catch (cause) {
    treeError.value = `右表元数据加载失败：${cause instanceof Error ? cause.message : String(cause)}`
  } finally {
    tableLoading.value = false
  }
}

function selectNode(node: TreeNode) {
  selected.value = node.value
  selectedLabel.value = node.label
}

function clearSelection() {
  selected.value = ''
  selectedLabel.value = '全部'
}

onMounted(() => {
  void loadTree()
  void loadTableMeta()
})
</script>

<template>
  <section class="lc-page">
    <div v-if="treeError" class="error" role="alert">{{ treeError }}</div>
    <div class="lc-tree-layout">
      <aside class="lc-tree-panel">
        <div class="lc-tree-head">
          <div class="lc-tree-title">{{ treeConfig.title ?? '目录' }}</div>
          <ElButton size="small" link type="primary" @click="loadTree">刷新</ElButton>
        </div>
        <input v-model="treeFilter" class="data-search lc-tree-search" placeholder="搜索目录" aria-label="搜索目录">
        <button type="button" class="split-item" :class="{ active: !selected }" @click="clearSelection">全部</button>
        <div v-loading="treeLoading" class="lc-tree-body">
          <ElTree
            v-if="filteredTree.length"
            :data="filteredTree"
            node-key="value"
            :props="{ label: 'label', children: 'children' }"
            highlight-current
            default-expand-all
            :expand-on-click-node="false"
            @node-click="selectNode"
          />
          <div v-else-if="!treeLoading" class="split-empty">暂无目录数据</div>
        </div>
      </aside>
      <main class="lc-tree-main">
        <div class="lc-tree-current">
          <span>当前节点：</span><strong>{{ selectedLabel }}</strong>
        </div>
        <div v-loading="tableLoading" class="lc-tree-table">
          <DataTable
            v-if="tableResource"
            :resource="tableResource"
            :auth="auth as any"
            :fixed-query="fixedQuery"
            :read-only="descriptor.page?.readOnly"
          />
        </div>
      </main>
    </div>
  </section>
</template>
