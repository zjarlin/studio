<script setup lang="ts">
import { Setting } from '@element-plus/icons-vue'
import type { NodeDataRequest, SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import TreeCascader from '@ui-kit/components/tree-cascader/TreeCascader.vue'
import { ElButton, ElInput } from 'element-plus'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { normalizeCategoryTreeOptions, resolveFilterBarConfig } from './page-widgets.mjs'
import PagePanel from './PagePanel.vue'

// 筛选栏控件：一行里「分类级联 + 关键词搜索 + 分类维护」。
//
// 它和查询栏不是同一个东西：查询栏是「填字段 → 点查询」的显式提交，
// 筛选栏是「边输边筛 + 分类下拉」，每次变更都要立刻落到列表上。
// 控件仍然只上抛意图：取分类树、查列表、开分类维护抽屉全部由宿主执行。
const props = defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    data?: Record<string, unknown>
    editing?: boolean
}>()
const emit = defineEmits<{ request: [request: Omit<NodeDataRequest, 'nodeId'>] }>()

const settings = computed(() => resolveFilterBarConfig(props.config))
const source = computed(() => settings.value.source)
// 分类选项来自宿主：筛选栏自己不请求接口，`none` 来源时宿主给空数组。
const categoryOptions = computed(() => normalizeCategoryTreeOptions(props.data?.categories))
const status = computed(() => String(props.data?.status ?? 'idle'))
const error = computed(() => (props.data?.error ? String(props.data.error) : ''))

const keyword = ref('')
const categoryId = ref('')

/**
 * 条件指纹：只比「真正会下发的那部分」。
 * 页码是分页控件的事，空值等于没有条件——这两类差异不该被当成一次新查询。
 */
function signatureOf(query: Record<string, unknown> | undefined) {
    const normalized: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(query ?? {})) {
        if (key === 'pageNo' || key === 'pageSize') continue
        if (value === undefined || value === null) continue
        if (typeof value === 'string' && !value.trim()) continue
        normalized[key] = value
    }
    return JSON.stringify(normalized)
}

/** 上一次真正上抛的条件：同一份条件不重复请求，避免回填与输入互相触发。 */
let lastSent = ''

/**
 * 外部条件回填：重置、切换产品上下文、别的控件改写同来源条件时，
 * 筛选栏要跟着显示同一份条件，不能自己留一份孤立的值。
 * 指纹同步更新，否则「外部清空后重新输入同样的词」会被当成重复请求吞掉。
 */
watch(
    () => props.data?.query as Record<string, unknown> | undefined,
    (query) => {
        const field = settings.value.keywordField
        const nextKeyword = query?.[field]
        keyword.value = nextKeyword === undefined || nextKeyword === null ? '' : String(nextKeyword)
        const nextCategory = query?.categoryId
        categoryId.value = nextCategory === undefined || nextCategory === null ? '' : String(nextCategory)
        lastSent = signatureOf(query)
    },
    { deep: true, immediate: true }
)

/**
 * 合并成一份完整的来源级条件再上抛。
 *
 * 宿主按来源保存「当前条件」并为整份条件取数，所以这里必须带上其他控件已经生效的字段；
 * 只发自己那一项会把查询栏填过的条件冲掉。`pageNo`/`pageSize` 不进条件：
 * 条件变了本来就该回到第 1 页，把页码写进条件会让分页按钮失效。
 */
function currentQuery(): Record<string, unknown> {
    const query: Record<string, unknown> = { ...((props.data?.query as Record<string, unknown>) ?? {}) }
    delete query.pageNo
    delete query.pageSize
    delete query[settings.value.keywordField]
    delete query.categoryId
    const text = keyword.value.trim()
    // 空串不能下发：后端把空串当「等于空」匹配，会查出一张空表。
    if (text) query[settings.value.keywordField] = text
    if (categoryId.value) query.categoryId = categoryId.value
    return query
}

function commit() {
    const query = currentQuery()
    const signature = signatureOf(query)
    if (signature === lastSent) return
    lastSent = signature
    emit('request', { kind: 'query', params: { source: source.value, query } })
}

// 边输边筛按配置防抖：0 表示每次按键都查（本地数据源时更灵敏）。
let timer: ReturnType<typeof setTimeout> | undefined
function stopTimer() {
    if (timer) clearTimeout(timer)
    timer = undefined
}
function onKeywordInput(value: string) {
    keyword.value = value ?? ''
    stopTimer()
    const wait = settings.value.debounce
    if (wait <= 0) {
        commit()
        return
    }
    timer = setTimeout(commit, wait)
}
/** 回车与清空是「我现在就要结果」：立刻发，不等防抖。 */
function flush() {
    stopTimer()
    commit()
}

function onCategoryChange(value: string) {
    categoryId.value = value ?? ''
    flush()
}

function manage() {
    if (props.editing === true) return
    emit('request', {
        kind: 'action',
        params: {
            source: source.value,
            action: settings.value.manageAction,
            // 打开的是哪一类的维护面板由配置决定：设备页筛的是设备分类，不是产品分类。
            payload: { kind: settings.value.categorySource }
        }
    })
}

onBeforeUnmount(stopTimer)
</script>

<template>
    <PagePanel kind="filter-bar" compact :background="String(config.panelBackground ?? '')"
        :border="String(config.panelBorder ?? '')" :title="String(config.title ?? '')" :status="status" :error="error">
        <div class="filter-bar">
            <TreeCascader v-if="settings.showCategory" :model-value="categoryId" class="filter-bar__category"
                data-filter-bar="category" :options="categoryOptions" placeholder="全部分类" aria-label="按分类筛选"
                :disabled="editing === true" @update:model-value="onCategoryChange" />
            <ElInput v-if="settings.showKeyword" :model-value="keyword" class="filter-bar__keyword"
                data-filter-bar="keyword" clearable :placeholder="settings.keywordPlaceholder"
                :disabled="editing === true" :aria-label="settings.keywordPlaceholder"
                @update:model-value="onKeywordInput" @keyup.enter="flush" @clear="flush" />
            <ElButton v-if="settings.showManage" class="filter-bar__manage" data-filter-bar="manage" text
                :icon="Setting" :disabled="editing === true" :aria-label="settings.manageLabel" @click="manage" />
        </div>
    </PagePanel>
</template>

<style scoped>
/* 一行到底：分类与齿轮不换行，让位的永远是中间的关键词输入。 */
.filter-bar {
    align-items: center;
    display: flex;
    flex-wrap: nowrap;
    gap: 8px;
    width: 100%;
}

/*
 * 分类占固定一档宽度（可压缩到 110px）：面包屑路径已整段省略，
 * 再窄就连末级分类都读不出来；省下的宽度全部让给关键词。
 */
.filter-bar__category {
    flex: 0 1 160px;
    min-width: 110px;
    width: 160px;
}

.filter-bar__keyword {
    flex: 1 1 100px;
    min-width: 100px;
}

.filter-bar__manage {
    flex: none;
    padding: 4px;
}
</style>
<style src="../../graphics/scada-theme.css" />
