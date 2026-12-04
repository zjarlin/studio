<script setup lang="ts">
import { Search } from '@element-plus/icons-vue'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { computed, nextTick, ref, watch } from 'vue'
import SymbolEditorDialog from './SymbolEditorDialog.vue'
import SymbolLibraryList from './SymbolLibraryList.vue'
import SymbolRecycleDialog from './SymbolRecycleDialog.vue'
import type { SymbolCategoryDisplayName } from './symbol-library-types.ts'
import { useSymbolLibrary } from './use-symbol-library.ts'

// 全局图元的唯一入口：列表、导入、编辑（含绘制）和回收站。
// 宿主只提供资产数组与权限禁用态，不再复制保存/校验逻辑。
const props = withDefaults(
    defineProps<{
        assets: ScadaResource[]
        disabled?: boolean
        /** inline：画布侧栏可折叠块；page：工作台「图元工坊」整页。 */
        variant?: 'inline' | 'page'
        /** 左侧分栏选中的图元标识：列表里高亮同一条。 */
        selectedCode?: string
        /**
         * 「打开这条图元」的请求（分栏点图元即编辑）。
         *
         * 带自增 `seq` 而不是只有标识：同一条图元再点一次（编辑器已经关掉）也必须
         * 重新打开，只比标识看不出第二次点击与上一次的差别。
         */
        openSymbol?: { code: string; seq: number }
        categoryDisplayName?: SymbolCategoryDisplayName
    }>(),
    { variant: 'inline', selectedCode: '' }
)
const emit = defineEmits<{
    assets: [assets: ScadaResource[]]
    dirty: [value: boolean]
    saving: [value: boolean]
    /** 一条打开请求已经处理过（无论找没找到、开没开）：宿主据此清空请求。 */
    opened: [seq: number]
}>()

const fileInput = ref<HTMLInputElement>()
/**
 * 空态文案：两种空白是两件事，不能共用一句话。
 *
 * 库里一条图元都没有（还没导入、或全被归档）时说「尚未导入」；有图元但这一词没命中时
 * 说「没有匹配」。混用会让人以为图元被删了 —— 搜索框就摆在页头，两种空白挨得很近，
 * 文案错了就是一次误以为的丢数据。
 */
const emptyDescription = computed(() =>
    symbols.value.length ? '没有匹配的图元' : '尚未导入全局图元'
)
// 模板图元在工坊里要能一眼辨认：它们有 template 配方，参数可按节点覆盖。
const templateCount = computed(
    () => catalog.value.filter((symbol) => Boolean(symbol.template?.source)).length
)
const editorDialog = ref<InstanceType<typeof SymbolEditorDialog>>()
const {
    form,
    categoryChoices,
    editorVisible,
    recycleVisible,
    saving,
    recycleBusy,
    recycleError,
    archived,
    archivedTotal,
    archivedPage,
    symbols,
    catalog,
    items,
    groups,
    keyword,
    page,
    pageSize,
    pageSizes,
    filteredItems,
    view,
    reveal,
    editorDraft,
    importFile,
    openEditor,
    saveDraft,
    restoreVersion,
    archive,
    openRecycle,
    loadArchived,
    restore
} = useSymbolLibrary({
    assets: () => props.assets,
    disabled: () => Boolean(props.disabled),
    onAssets: (assets) => emit('assets', assets),
    onDirty: (value) => emit('dirty', value),
    onSaving: (value) => emit('saving', value),
    categoryDisplayName: (category, equipmentType) => props.categoryDisplayName?.(category, equipmentType),
    reloadChanges: () => editorDialog.value?.reloadChanges()
})

/**
 * 左侧分栏选中一条图元：先把它所在的那一页翻出来，再交给列表去滚动高亮。
 *
 * 顺序不能反 —— 卡片不在本页时列表里根本没有那个 DOM，直接滚会静默什么也不做。
 * `reveal()` 只翻页、不改关键词：被搜索词挡住的条目翻过去也仍然不可见，此时保持原页，
 * 不偷偷清掉用户刚打的字。
 */
watch(
    () => props.selectedCode,
    async (code) => {
        if (!code) return
        // 已经在本页就不翻：翻到同一页也会重置滚动位置。
        if (!reveal(code)) return
        // 翻页后本页卡片在下一帧才渲染出来，列表的滚动逻辑要等它。
        await nextTick()
    }
)

/**
 * 「点分栏里的图元 → 弹出编辑器」。
 *
 * 请求由宿主以 `{ code, seq }` 传进来，`seq` 每次点击都递增：只比标识的话，
 * 「关掉编辑器再点同一条」看不出差别。处理完回一条 `opened` 让宿主清空请求，
 * 于是换工具再回来（组件重挂载）不会凭空再弹一次。
 *
 * 上游 `GlobalSymbolLibrary` 只在图元清单就绪后才挂载本组件（`v-if="loaded"`），
 * 所以这里「找不到这条」只可能是它已经不在库里（归档 / 换了租户），按消费处理；
 * 留着不消费会让每次清单变化都重试一遍并静默积压。
 */
let handledSeq = 0
watch(
    () => [props.openSymbol?.seq ?? 0, props.openSymbol?.code ?? '', symbols.value] as const,
    ([seq, code]) => {
        if (!seq || seq === handledSeq) return
        // 先记账再开：`openEditor()` 对不合法的图元（历史脏数据、缺部件）会抛，
        // 那也算这条请求处理完了，否则列表每变一次就重试一遍、反复报同一个错。
        handledSeq = seq
        try {
            const asset = symbols.value.find((item) => item.code === code)
            // 编辑器已经开在这条上就不再重开：双击会连发三条请求，重开等于把
            // 用户刚改的草稿按库里的旧内容重置一遍（表现为「刚打的字自己没了」）。
            if (asset && !(editorVisible.value && form.code === asset.code)) openEditor(asset)
        } finally {
            // 打不开也要回执：宿主留着请求的话，换工具再回来会重挂载并再试一遍。
            emit('opened', seq)
        }
    },
    { immediate: true, flush: 'post' }
)
</script>

<template>
    <!-- 同一份列表、导入、编辑与回收站逻辑：侧栏是折叠块，工坊是整页，不复制第二套保存链路。 -->
    <section v-if="variant === 'page'" class="symbol-workshop">
        <header class="symbol-workshop__header">
            <h2>图元工坊</h2>
            <div class="symbol-workshop__actions">
                <ElInput v-model="keyword" class="symbol-workshop__search" clearable :prefix-icon="Search"
                    placeholder="搜索名称、标识或分类" aria-label="搜索图元" />
                <ElButton type="primary" :disabled="disabled || saving" @click="openEditor()">新建图元</ElButton>
                <ElButton :disabled="disabled || saving" @click="fileInput?.click()">导入图标</ElButton>
                <ElButton :disabled="disabled || saving" @click="openRecycle">回收站</ElButton>
                <slot name="summary-actions" />
            </div>
        </header>
        <div class="symbol-workshop__summary">
            <span>共 {{ symbols.length }} 个全局图元</span>
            <span>{{ groups.length }} 个分类</span>
            <span>{{ templateCount }} 个模板图元</span>
            <!-- 只有筛掉了东西才说命中多少：没搜索时这条数字与「共」逐字重复。 -->
            <span v-if="filteredItems.length !== symbols.length">当前筛选命中 {{ filteredItems.length }} 个</span>
            <span v-if="view.pageCount > 1">第 {{ view.page }} / {{ view.pageCount }} 页</span>
        </div>
        <input ref="fileInput" hidden type="file" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
            @change="importFile" />
        <!-- 整页工坊按「分类 › 设备族」分小节，再按最终顺序切页：579 个图元一屏铺不下，
             找一类只能靠搜索，翻到第几屏只由页码决定。 -->
        <SymbolLibraryList class="symbol-workshop__list" variant="page" :items="view.items"
            :groups="view.sections" :catalog="catalog" :disabled="disabled" :busy="saving"
            :selected-code="selectedCode" :empty-description="emptyDescription" @edit="openEditor" @archive="archive" />
        <div v-if="view.pageCount > 1" class="symbol-workshop__pager">
            <span class="symbol-workshop__range">第 {{ view.start }}–{{ view.end }} 条 / 共 {{ view.total }} 条</span>
            <!-- `aria-label` 是给验收脚本定位用的锚点：分页条与接口库的分页条同页出现时，
                 按角色查会撞名。 -->
            <ElPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="pageSizes"
                :total="view.total" layout="sizes, prev, pager, next" background aria-label="图元分页" />
        </div>
    </section>

    <details v-else class="project-symbols">
        <summary>
            <span class="project-symbols__title">共享图库</span>
            <span class="project-symbols__level">全局共享</span>
            <span class="project-symbols__count">{{ symbols.length }}</span>
            <span class="project-symbols__summary-actions">
                <slot name="summary-actions" />
            </span>
        </summary>
        <div class="project-symbols__body">
            <div class="project-symbols__actions">
                <ElButton size="small" type="primary" :disabled="disabled || saving" @click="fileInput?.click()">导入图标
                </ElButton>
                <ElButton size="small" :disabled="disabled || saving" @click="openEditor()">新建图元</ElButton>
                <ElButton size="small" :disabled="disabled || saving" @click="openRecycle">回收站</ElButton>
                <input ref="fileInput" hidden type="file"
                    accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml" @change="importFile" />
            </div>
            <!-- 侧栏空间小：不插小节头，保持一条紧凑清单。 -->
            <SymbolLibraryList :items="items" :catalog="catalog" :disabled="disabled" :busy="saving"
                :selected-code="selectedCode" @edit="openEditor" @archive="archive" />
        </div>
    </details>

    <SymbolEditorDialog ref="editorDialog" v-model="editorVisible" :form="form" :draft="editorDraft" :assets="assets"
        :category-choices="categoryChoices" :disabled="disabled" :saving="saving"
        @save="saveDraft" @restore="restoreVersion" />
    <SymbolRecycleDialog v-model="recycleVisible" :items="archived" :total="archivedTotal" :page="archivedPage"
        :busy="recycleBusy" :error="recycleError" :disabled="disabled" :saving="saving" @page="loadArchived"
        @restore="restore" />
</template>

<style scoped>
/*
 * 整页工坊是一屏固定布局：页头、统计、分页条都不动，只有卡片网格自己滚。
 *
 * 不这么做时 24 张卡片会把分页条推到两屏之外 —— 想翻页得先滚到底，
 * 翻完还要滚回顶部找刚才看的那一排；分页的存在感直接消失。
 */
.symbol-workshop {
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
    padding: 14px 16px;
    overflow: hidden;
}

.symbol-workshop__header,
.symbol-workshop__summary,
.symbol-workshop__pager {
    flex: 0 0 auto;
}

.symbol-workshop__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    justify-content: space-between;
}

.symbol-workshop__header h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
}

.symbol-workshop__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
}

/* 搜索框宽度固定，但它比按钮先让位：窄屏上按钮会折行，输入框不该被挤成 60px。 */
.symbol-workshop__search {
    width: 220px;
    max-width: 100%;
}

.symbol-workshop__actions .el-button {
    margin-left: 0;
}

.symbol-workshop__summary {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.symbol-workshop__list {
    flex: 1 1 auto;
    min-height: 0;
    /* 只有网格滚动：页头、统计与分页条始终在屏幕上。 */
    overflow-y: auto;
    padding-right: 4px;
}

/* 分页条与「第几页」同一条视觉通道：左边是条目区间，右边是页码。 */
.symbol-workshop__pager {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.symbol-workshop__range {
    color: var(--el-text-color-secondary);
    font-size: 11px;
}

.project-symbols {
    flex: 0 0 auto;
    border: 0;
    border-radius: 0;
    padding: 0;
    background: transparent;
}

.project-symbols>summary {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 24px;
    padding: 2px 2px;
    cursor: pointer;
    font-size: 11px;
    font-weight: 600;
    color: var(--el-text-color-regular);
    list-style: none;
}

.project-symbols>summary::-webkit-details-marker {
    display: none;
}

.project-symbols>summary::before {
    content: '▸';
    color: var(--el-text-color-secondary);
    font-size: 9px;
    flex: 0 0 9px;
}

.project-symbols[open]>summary::before {
    content: '▾';
}

.project-symbols__title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.project-symbols__level {
    flex: 0 0 auto;
    padding: 0 3px;
    border-radius: 3px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
    font-size: 9px;
    font-weight: 400;
}

.project-symbols__count {
    color: var(--el-text-color-secondary);
    font: 9px monospace;
}

.project-symbols__summary-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 4px;
    font-weight: 400;
}

.project-symbols__body {
    max-height: 180px;
    overflow-y: auto;
    padding: 4px 2px 6px 13px;
}

.project-symbols__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 2px 0 6px;
}

.project-symbols__actions .el-button {
    margin-left: 0;
}
</style>
