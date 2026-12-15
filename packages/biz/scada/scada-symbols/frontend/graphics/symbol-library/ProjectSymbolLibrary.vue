<script setup lang="ts">
import { Plus, Search } from '@element-plus/icons-vue'
import { text3dMessages } from '@scada-3d/views/scada/text-to-3d/messages.ts'
import type { EquipmentType } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import CardMatrix from '@zjarlin/ui-compose/card-matrix'
import SectionList from '@zjarlin/ui-compose/section-list'
import { computed, defineAsyncComponent, inject, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { routerKey } from 'vue-router'
import SymbolEditorDialog from './SymbolEditorDialog.vue'
import SymbolLibraryCard from './SymbolLibraryCard.vue'
import SymbolRecycleDialog from './SymbolRecycleDialog.vue'
import type { SymbolCategoryDisplayName } from './symbol-library-types.ts'
import { useSymbolLibrary } from './use-symbol-library.ts'

// 全局图元的唯一入口：工坊页、导入、编辑（含绘制）和回收站。
// 宿主只提供资产数组与权限禁用态，不再复制保存/校验逻辑。
const props = withDefaults(
    defineProps<{
        assets: ScadaResource[]
        disabled?: boolean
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
    { selectedCode: '' }
)
const emit = defineEmits<{
    assets: [assets: ScadaResource[]]
    dirty: [value: boolean]
    saving: [value: boolean]
    /** 一条打开请求已经处理过（无论找没找到、开没开）：宿主据此清空请求。 */
    opened: [seq: number]
}>()

const fileInput = ref<HTMLInputElement>()
const IndustrialSymbolGallery = defineAsyncComponent(() => import('@scada-3d/graphics/industrial-symbols/IndustrialSymbolGallery.vue'))
const { t } = useI18n({ useScope: 'local', messages: text3dMessages })
const router = inject(routerKey, null)
const localDimension = ref('2d')
const dimension = computed(() => {
    const value = router ? router.currentRoute.value.query.symbolView : localDimension.value
    return value === '3d' ? '3d' : '2d'
})
const industrial = computed(() => dimension.value === '3d')
const preset = ref<EquipmentType>()

function changeDimension(value: string) {
    if (value === dimension.value) { return }
    keyword.value = ''
    if (!router) {
        localDimension.value = value
        return
    }
    const route = router.currentRoute.value
    const query = { ...route.query, symbolView: value === '3d' ? '3d' : undefined }
    void router.push({ query, hash: route.hash })
}

function createIndustrial(type?: EquipmentType) {
    preset.value = type
    openEditor(undefined, true)
}

function actOnSymbol(code: string, action: (item: ScadaResource) => void) {
    const asset = allSymbols.value.find(item => item.code === code)
    if (asset) { action(asset) }
}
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
    industrialEditor,
    recycleVisible,
    saving,
    recycleBusy,
    recycleError,
    archived,
    archivedTotal,
    archivedPage,
    allSymbols,
    symbols,
    catalog,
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

const listRoot = ref<HTMLElement>()

/**
 * 左侧分栏选中一条图元：先把它所在的那一页翻出来，再滚动高亮。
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
        // 翻页后本页卡片在下一帧才渲染出来，滚动要等它。
        await nextTick()
        const cards = Array.from(listRoot.value?.querySelectorAll<HTMLElement>('[data-asset-code]') ?? [])
        cards.find((card) => card.dataset.assetCode === code)?.scrollIntoView({ block: 'nearest' })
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
    () => [props.openSymbol?.seq ?? 0, props.openSymbol?.code ?? '', allSymbols.value] as const,
    ([seq, code]) => {
        if (!seq || seq === handledSeq) return
        // 先记账再开：`openEditor()` 对不合法的图元（历史脏数据、缺部件）会抛，
        // 那也算这条请求处理完了，否则列表每变一次就重试一遍、反复报同一个错。
        handledSeq = seq
        try {
            const asset = allSymbols.value.find((item) => item.code === code)
            // 编辑器已经开在这条上就不再重开：双击会连发三条请求，重开等于把
            // 用户刚改的草稿按库里的旧内容重置一遍（表现为「刚打的字自己没了」）。
            if (asset && !(editorVisible.value && form.code === asset.code)) {
                changeDimension(asset.content.industrialSymbol ? '3d' : '2d')
                openEditor(asset)
            }
        } finally {
            // 打不开也要回执：宿主留着请求的话，换工具再回来会重挂载并再试一遍。
            emit('opened', seq)
        }
    },
    { immediate: true, flush: 'post' }
)
</script>

<template>
    <section class="symbol-workshop flex h-full min-h-0 flex-col gap-[10px] overflow-hidden px-[16px] py-[14px]">
        <header class="symbol-workshop__header flex flex-none flex-wrap items-center justify-between gap-[12px]">
            <div class="flex flex-wrap items-center gap-[12px]">
                <h2 class="m-0 text-[15px] font-semibold">图元工坊</h2>
                <el-radio-group :model-value="dimension" :aria-label="t('dimension')" :disabled="saving || editorVisible" size="small"
                    @change="changeDimension(String($event))">
                    <el-radio-button value="2d">{{ t('library2d') }}</el-radio-button>
                    <el-radio-button value="3d">{{ t('library3d') }}</el-radio-button>
                </el-radio-group>
            </div>
            <div class="symbol-workshop__actions flex flex-wrap items-center gap-[6px] [&_.el-button]:ml-0">
                <ElInput v-model="keyword" class="symbol-workshop__search w-[220px] max-w-full" clearable
                    :prefix-icon="Search"
                    placeholder="搜索名称、标识或分类" aria-label="搜索图元" />
                <ElButton v-if="industrial" type="primary" :icon="Plus" :disabled="disabled || saving" @click="createIndustrial()">{{ t('newSymbol') }}</ElButton>
                <ElButton v-else class="!ml-0" type="primary" :disabled="disabled || saving" @click="openEditor()">新建图元</ElButton>
                <ElButton v-if="!industrial" class="!ml-0" :disabled="disabled || saving" @click="fileInput?.click()">导入图标</ElButton>
                <ElButton class="!ml-0" :disabled="disabled || saving" @click="openRecycle">回收站</ElButton>
                <slot name="summary-actions" />
            </div>
        </header>
        <IndustrialSymbolGallery v-if="industrial" :assets="allSymbols" :disabled="disabled || saving" :keyword="keyword" :selected-code="selectedCode"
            @create="createIndustrial" @edit="actOnSymbol($event, openEditor)" @archive="actOnSymbol($event, archive)" />
        <template v-else>
        <div class="symbol-workshop__summary flex flex-none flex-wrap gap-[12px] text-[11px] text-muted">
            <span>共 {{ symbols.length }} 个全局图元</span>
            <span>{{ groups.length }} 个分类</span>
            <span>{{ templateCount }} 个模板图元</span>
            <!-- 只有筛掉了东西才说命中多少：没搜索时这条数字与「共」逐字重复。 -->
            <span v-if="filteredItems.length !== symbols.length">当前筛选命中 {{ filteredItems.length }} 个</span>
            <span v-if="view.pageCount > 1">第 {{ view.page }} / {{ view.pageCount }} 页</span>
        </div>
        <input ref="fileInput" hidden type="file" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
            @change="importFile" />
        <!-- 分类 › 设备族两层小节由 SectionList 渲染，卡片阵列由 CardMatrix 渲染。
             一屏铺不下时按最终顺序切页；找一类只靠搜索，翻到第几屏只由页码决定。 -->
        <div ref="listRoot" class="symbol-workshop__list min-h-0 flex-auto overflow-y-auto pr-[4px]">
            <!-- 折叠状态交给 SectionList 自己维护：它只记被用户收起的键，
                 搜索或翻页后新出现的小节默认展开，收起过的保持收起。 -->
            <SectionList v-if="view.items.length" :sections="view.sections">
                <template #section="{ items }">
                    <CardMatrix :items="items" :key-of="(item) => item.asset.id">
                        <template #default="{ item }">
                            <SymbolLibraryCard :item="item" :catalog="catalog"
                                :selected="item.asset.code === selectedCode" :disabled="disabled" :busy="saving"
                                @edit="openEditor" @archive="archive" />
                        </template>
                    </CardMatrix>
                </template>
            </SectionList>
            <ElEmpty v-else :description="emptyDescription" :image-size="32" />
        </div>
        <div v-if="view.pageCount > 1"
            class="symbol-workshop__pager flex flex-none flex-wrap items-center justify-between gap-[8px]">
            <span class="symbol-workshop__range text-[11px] text-muted">第 {{ view.start }}–{{ view.end }} 条 / 共 {{
                view.total }} 条</span>
            <!-- `aria-label` 是给验收脚本定位用的锚点：分页条与接口库的分页条同页出现时，
                 按角色查会撞名。 -->
            <ElPagination v-model:current-page="page" v-model:page-size="pageSize" :page-sizes="pageSizes"
                :total="view.total" layout="sizes, prev, pager, next" background aria-label="图元分页" />
        </div>
        </template>
    </section>

    <SymbolEditorDialog ref="editorDialog" v-model="editorVisible" :form="form" :draft="editorDraft" :assets="assets"
        :industrial="industrialEditor" :preset="preset"
        :category-choices="categoryChoices" :disabled="disabled" :saving="saving"
        @save="saveDraft" @restore="restoreVersion" />
    <SymbolRecycleDialog v-model="recycleVisible" :items="archived" :total="archivedTotal" :page="archivedPage"
        :busy="recycleBusy" :error="recycleError" :disabled="disabled" :saving="saving" @page="loadArchived"
        @restore="restore" />
</template>
