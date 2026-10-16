<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NodeDataRequest, SymbolNodeView } from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import { filterCategoryNodes, normalizeCategoryNodes } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 分类树控件：只渲染宿主给的分类数据，点击节点上抛 select 请求，不自行取数。
const props = defineProps<{
  node: SymbolNodeView
  config: Record<string, unknown>
  data?: Record<string, unknown>
  editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

const keyword = ref('')
const selectedId = ref<string | number>('')

const nodes = computed(() => normalizeCategoryNodes(props.data?.tree ?? []))
const visible = computed(() => filterCategoryNodes(nodes.value, keyword.value))
const selected = computed(() => props.data?.selectedId ?? '')

watch(
  selected,
  (value) => {
    if (value !== '' && value !== undefined && value !== null) {
      selectedId.value = value as string | number
    }
  },
  { immediate: true }
)
function pick(node: { id: string | number }) {
  selectedId.value = node.id
  emit('request', {
    kind: 'select',
    params: {
      source: String(props.config.source ?? ''),
      categoryId: node.id
    }
  })
}

function clear() {
  selectedId.value = ''
  emit('request', {
    kind: 'select',
    params: { source: String(props.config.source ?? ''), categoryId: '' }
  })
}

function refresh() {
  emit('request', { kind: 'refresh', params: { source: String(props.config.source ?? '') } })
}
</script>

<template>
  <PagePanel
    kind="category-tree"
    :title="String(config.title ?? '分类')"
    :subtitle="String(config.subtitle ?? '')"
    :status="String(data?.status ?? 'idle')"
    :error="data?.error ? String(data.error) : ''"
  >
    <div class="tree-tools">
      <input v-model="keyword" type="search" placeholder="请输入关键词" aria-label="分类关键词" />
      <button type="button" title="刷新分类" :disabled="editing === true" @click="refresh">刷新</button>
      <button type="button" title="清除选择" :disabled="editing === true" @click="clear">全部</button>
    </div>
    <ul class="tree-list">
      <li v-for="item in visible" :key="item.id">
        <button
          type="button"
          :class="{ active: String(item.id) === String(selectedId) }"
          :data-category-id="item.id"
          :disabled="editing === true"
          @click="pick(item)"
        >
          {{ item.label }}
        </button>
        <ul v-if="item.children?.length">
          <li v-for="child in item.children" :key="child.id">
            <button
              type="button"
              :class="{ active: String(child.id) === String(selectedId) }"
              :data-category-id="child.id"
              :disabled="editing === true"
              @click="pick(child)"
            >
              {{ child.label }}
            </button>
          </li>
        </ul>
      </li>
    </ul>
    <p v-if="!visible.length" class="tree-empty">暂无分类</p>
  </PagePanel>
</template>

<style scoped>
.tree-tools {
  display: flex;
  gap: 6px;
  margin-bottom: 6px;
}
.tree-tools input {
  background: #08131d;
  border: 1px solid #1d3242;
  border-radius: 4px;
  color: #cfe3f0;
  flex: 1;
  min-width: 0;
  padding: 3px 6px;
}
.tree-tools button {
  background: #16303f;
  border: 1px solid #24506a;
  border-radius: 4px;
  color: #cfe3f0;
  cursor: pointer;
  padding: 3px 8px;
}
.tree-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.tree-list ul {
  list-style: none;
  margin: 0;
  padding-left: 12px;
}
.tree-list button {
  background: transparent;
  border: 0;
  border-radius: 4px;
  color: #cfe3f0;
  cursor: pointer;
  display: block;
  padding: 3px 6px;
  text-align: left;
  width: 100%;
}
.tree-list button.active {
  background: #1d3d54;
  color: #7dd3fc;
}
.tree-list button:disabled {
  cursor: default;
  opacity: 0.85;
}
.tree-empty {
  color: #7d95a6;
  margin: 6px 0 0;
  text-align: center;
}
</style>
