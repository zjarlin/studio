<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NodeDataRequest, SymbolNodeView } from '../../../../../canvas-kernel/ui/src/plugin/types.d.mts'
import { filterCategoryNodes, normalizeCategoryNodes, resolveTreeNodes } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 树控件：左侧树默认是业务产品本身（不引入分类概念）——配了 tree 就用配置项，
// 没配才回落到宿主按数据来源取的产品列表。点击节点只上抛 select 请求，不自行取数。
const props = defineProps<{
  node: SymbolNodeView
  config: Record<string, unknown>
  data?: Record<string, unknown>
  editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

const keyword = ref('')
const selectedId = ref<string | number>('')

// 配置树优先：配置了静态数据就不再看宿主返回，避免两套数据互相打架。
const configured = computed(() => resolveTreeNodes(props.config))
const nodes = computed(() =>
  configured.value.length ? configured.value : normalizeCategoryNodes(props.data?.tree ?? [])
)
const visible = computed(() => filterCategoryNodes(nodes.value, keyword.value))
const selected = computed(() => props.data?.selectedId ?? '')
// 计数值来自产品接口的全局统计，和当前项目/筛选下的列表可能不一致；关掉时只显示名称。
const showCount = computed(() => props.config.showCount !== false)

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
      categoryId: node.id,
      // 配置了「联动列表节点」时明确告诉宿主该刷新哪张表；没配则沿用同来源联动。
      // 布局树会告诉宿主「选中后要刷新哪张表」，平铺场景留空即沿用同来源联动。
      ...(String(props.config.linkSource ?? '') ? { linkedTo: String(props.config.linkSource) } : {})
    }
  })
}

function clear() {
  selectedId.value = ''
  emit('request', {
    kind: 'select',
    params: {
      source: String(props.config.source ?? ''),
      categoryId: '',
      ...(String(props.config.linkSource ?? '') ? { linkedTo: String(props.config.linkSource) } : {})
    }
  })
}

function refresh() {
  emit('request', { kind: 'refresh', params: { source: String(props.config.source ?? '') } })
}
</script>

<template>
  <PagePanel
    kind="category-tree"
    :title="String(config.title ?? '产品')"
    :subtitle="String(config.subtitle ?? '')"
    :status="String(configured.length ? 'ready' : data?.status ?? 'idle')"
    :error="data?.error ? String(data.error) : ''"
  >
    <div class="tree-tools">
      <input v-model="keyword" type="search" placeholder="请输入关键词" aria-label="产品关键词" />
      <button type="button" title="刷新产品" :disabled="editing === true" @click="refresh">刷新</button>
      <button type="button" title="清除选择" :disabled="editing === true" @click="clear">全部</button>
    </div>
    <ul class="tree-list">
      <li v-for="item in visible" :key="item.id">
        <button
          type="button"
          :class="{ active: String(item.id) === String(selectedId) }"
          :data-category-id="item.id"
          :data-tree-id="item.id"
          :disabled="editing === true"
          @click="pick(item)"
        >
          <span class="tree-label">{{ item.label }}</span>
          <span v-if="showCount && item.count" class="tree-count">{{ item.count }}</span>
        </button>
        <ul v-if="item.children?.length">
          <li v-for="child in item.children" :key="child.id">
            <button
              type="button"
              :class="{ active: String(child.id) === String(selectedId) }"
              :data-category-id="child.id"
              :data-tree-id="child.id"
              :disabled="editing === true"
              @click="pick(child)"
            >
              <span class="tree-label">{{ child.label }}</span>
              <span v-if="showCount && child.count" class="tree-count">{{ child.count }}</span>
            </button>
          </li>
        </ul>
      </li>
    </ul>
    <p v-if="!visible.length" class="tree-empty">暂无产品</p>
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
  display: flex;
  gap: 8px;
  justify-content: space-between;
}
.tree-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-count {
  color: var(--scada-widget-muted);
  font-variant-numeric: tabular-nums;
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
