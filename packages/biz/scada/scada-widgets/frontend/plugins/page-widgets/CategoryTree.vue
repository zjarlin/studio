<script setup lang="ts">
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import { ElButton, ElInput, ElTree } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { filterCategoryNodes, normalizeCategoryNodes, resolveTreeNodes } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 树控件：左侧树默认是业务产品本身（不引入分类概念）——配了 tree 就用配置项，
// 没配才回落到宿主按数据来源取的产品列表。点击节点只上抛 select 请求，不自行取数。
// 用 Element Plus 的 el-tree 渲染（层级、缩进、展开与生成页一致）；
// 节点内容仍由自己渲染，保住 data-tree-id / data-category-id / active 这些既有钩子。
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
// 过滤走共享纯函数（保留命中项的所有上级），不用 el-tree 自带 filter，避免两套筛选规则漂移。
const visible = computed(() => filterCategoryNodes(nodes.value, keyword.value))
const selected = computed(() => props.data?.selectedId ?? '')
// 计数值来自产品接口的全局统计，和当前租户/筛选下的列表可能不一致；关掉时只显示名称。
const showCount = computed(() => props.config.showCount !== false)
const treeProps = { label: 'label', children: 'children' }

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
    <PagePanel kind="category-tree" :background="String(config.panelBackground ?? '')"
        :border="String(config.panelBorder ?? '')" :title="String(config.title ?? '产品')" :subtitle="String(config.subtitle ?? '')"
        :status="String(configured.length ? 'ready' : data?.status ?? 'idle')"
        :error="data?.error ? String(data.error) : ''">
        <div class="tree-tools">
            <ElInput v-model="keyword" clearable class="tree-search" placeholder="请输入关键词" aria-label="产品关键词" />
            <ElButton title="刷新产品" :disabled="editing === true" @click="refresh">
                刷新
            </ElButton>
            <ElButton title="清除选择" :disabled="editing === true" @click="clear">
                全部
            </ElButton>
        </div>
        <ElTree class="tree-list" :data="visible" node-key="id" :props="treeProps"
            :current-node-key="selectedId === '' ? undefined : selectedId" :expand-on-click-node="false"
            :default-expand-all="true" highlight-current @node-click="pick">
            <template #default="{ data }">
                <!-- 节点仍是一个 button：既有宿主/E2E 按 role=button 取节点，键盘也能操作。
             class 只放 active（宿主与 E2E 用它判断选中），定位一律走 data-tree-id。 -->
                <button type="button" :class="{ active: String(data.id) === String(selectedId) }"
                    :data-tree-id="data.id" :data-category-id="data.id" :disabled="editing === true"
                    @click.stop="pick(data)">
                    <span class="tree-label">{{ data.label }}</span>
                    <span v-if="showCount && data.count" class="tree-count">{{ data.count }}</span>
                </button>
            </template>
        </ElTree>
        <p v-if="!visible.length" class="tree-empty">暂无产品</p>
    </PagePanel>
</template>

<style scoped>
.tree-tools {
    display: flex;
    gap: 6px;
    margin-bottom: 6px;
}

.tree-search {
    flex: 1;
    min-width: 0;
}

.tree-list :deep([data-tree-id]) {
    align-items: center;
    background: transparent;
    border: 0;
    color: var(--scada-widget-text);
    cursor: pointer;
    display: flex;
    flex: 1;
    font: inherit;
    gap: 8px;
    justify-content: space-between;
    min-width: 0;
    padding: 0;
    text-align: left;
}

.tree-list :deep([data-tree-id].active) {
    color: var(--scada-widget-accent);
}

.tree-list :deep([data-tree-id]:disabled) {
    cursor: default;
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

.tree-empty {
    color: var(--scada-widget-muted);
    margin: 6px 0 0;
    text-align: center;
}
</style>
