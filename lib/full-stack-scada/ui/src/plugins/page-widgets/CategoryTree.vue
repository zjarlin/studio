<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NodeDataRequest, SymbolNodeView } from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import { filterCategoryNodes, normalizeCategoryNodes, resolveTreeNodes } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 分类树控件：左侧树是配置出来的数据——配了 tree 就用配置项（含父子层级），
// 没配才回落到宿主按数据来源取的分类树。点击节点只上抛 select 请求，不自行取数。
const props = defineProps<{
  node: SymbolNodeView
  config: Record<string, unknown>
  data?: Record<string, unknown>
  editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

const keyword = ref('')
const selectedId = ref<string | number>('')

// 配置树优先：配置了静态分类就不再看宿主返回，避免两套数据互相打架。
const configured = computed(() => resolveTreeNodes(props.config))
const nodes = computed(() =>
  configured.value.length ? configured.value : normalizeCategoryNodes(props.data?.tree ?? [])
)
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
    :status="String(configured.length ? 'ready' : data?.status ?? 'idle')"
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
  background: var(--scada-widget-input);
  border: 1px solid var(--scada-widget-border);
  border-radius: 4px;
  color: var(--scada-widget-text);
  flex: 1;
  min-width: 0;
  padding: 3px 6px;
}
.tree-tools button {
  background: var(--scada-widget-button);
  border: 1px solid var(--scada-widget-button-border);
  border-radius: 4px;
  color: var(--scada-widget-text);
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
  color: var(--scada-widget-text);
  cursor: pointer;
  display: block;
  padding: 3px 6px;
  text-align: left;
  width: 100%;
}
.tree-list button.active {
  background: var(--scada-widget-active);
  color: var(--scada-widget-accent);
}
.tree-list button:disabled {
  cursor: default;
  opacity: 0.85;
}
.tree-empty {
  color: var(--scada-widget-muted);
  margin: 6px 0 0;
  text-align: center;
}
</style>
