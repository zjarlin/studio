<script setup lang="ts">
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import CardMatrix from '@ui-kit/components/high-level/card-matrix/CardMatrix.vue'
import { nextTick, ref, watch } from 'vue'
import SymbolLibraryCard from './SymbolLibraryCard.vue'
import type { SymbolListItem, SymbolListSection } from './symbol-library-types.ts'

// 只展示与发事件：排序、分类和保存规则都在 use-symbol-library 里。
// 每张卡片只有「编辑 / 归档」：编辑即绘制，图元不再分成元数据与几何两个入口。
// 条目与小节的类型住在同切片 `symbol-library-types.ts`：页面不得声明 `interface`
// （`frontend-architecture-check` 的 `vue-type-declaration`），而这两份形状还要被
// `use-symbol-library.ts` 与分栏树共用。

const props = withDefaults(
    defineProps<{
        items: SymbolListItem[]
        /**
         * 已分好组的条目（`useSymbolLibrary` 的 `groups`）。
         *
         * 传了就在列表里插两层小节标题：分类（「处理设备 · 118」），能分的再插设备族
         * （「池体 · 53」）。不传就是一条平铺清单，用于画布侧栏那种只有几行的位置。
         */
        groups?: SymbolListSection[]
        catalog: SymbolDefinition[]
        disabled?: boolean
        busy?: boolean
        /** inline：画布侧栏的紧凑行；page：图元工坊的卡片网格。 */
        variant?: 'inline' | 'page'
        /** 左侧分栏选中的条目：在右侧列表里高亮同一条并滚到可见处。 */
        selectedCode?: string
        /**
         * 空态文案。默认「尚未导入」用于画布侧栏；整页工坊按状态换词：
         * 库里没有图元时仍是这一句，有图元但没命中时才说「没有匹配的图元」。
         */
        emptyDescription?: string
    }>(),
    { variant: 'inline', selectedCode: '', groups: () => [], emptyDescription: '尚未导入全局图元' }
)
const emit = defineEmits<{
    edit: [asset: ScadaResource]
    archive: [asset: ScadaResource]
}>()

/** 有分组就按分组画小节；没有分组就是一条清单（画布侧栏）。 */
const sections = (): SymbolListSection[] =>
    props.groups.length ? props.groups : [{ key: '', label: '', count: props.items.length, items: props.items, groups: [] }]

const root = ref<HTMLElement>()
/**
 * `:is` 在 page 变体下是 CardMatrix 组件，模板 ref 拿到的是组件实例而不是元素；
 * 这里统一收敛成根 DOM，后面查卡片才不用区分两种变体。
 */
function setRoot(value: unknown) {
    if (value instanceof HTMLElement) {
        root.value = value
        return
    }
    const element = (value as { $el?: unknown } | null)?.$el
    root.value = element instanceof HTMLElement ? element : undefined
}
// 分栏选中后右侧列表可能翻了好几屏：高亮之外还要滚过去，否则等于没反应。
//
// 分页之后「滚动」只在条目**已经在本页**时才有意义：跨页的定位由宿主的 `reveal()`
// 先翻页、再等这一帧画出来，两侧顺序反了就会查不到卡片而静默不动。
watch(
    () => props.selectedCode,
    async (code) => {
        if (!code) return
        await nextTick()
        const cards = Array.from(root.value?.querySelectorAll<HTMLElement>('[data-asset-code]') ?? [])
        cards.find((card) => card.dataset.assetCode === code)?.scrollIntoView({ block: 'nearest' })
    }
)
</script>

<template>
    <div v-if="items.length" :ref="setRoot" class="symbol-list" :class="`symbol-list--${variant}`">
        <section v-for="section in sections()" :key="section.key || '__all__'" class="symbol-section"
            :data-section="section.key">
            <!-- 小节头只在真的有分组时出现：一条平铺清单不需要「全部 · 12」这种废话。 -->
            <h3 v-if="section.label" class="symbol-section__title">
                <span class="symbol-section__name">{{ section.label }}</span>
                <span class="symbol-section__count">{{ section.count }}</span>
            </h3>
            <template v-for="family in section.groups.length ? section.groups : [null]" :key="family?.key ?? ''">
                <h4 v-if="family" class="symbol-section__subtitle">
                    <span class="symbol-section__name">{{ family.label }}</span>
                    <span class="symbol-section__count">{{ family.count }}</span>
                </h4>
                <!--
                  两个变体的容器不同，槽也必须分开写：`CardMatrix` 只认默认作用域槽
                  （`#default="{ item }"`），直接塞子节点它会渲染出一片空白。
                -->
                <CardMatrix v-if="variant === 'page'" class="symbol-section__cards"
                    :items="family ? family.items : section.items" :key-of="(item) => item.asset.id">
                    <template #default="{ item }">
                        <SymbolLibraryCard :item="item" :catalog="catalog" :variant="variant"
                            :selected="item.asset.code === selectedCode" :disabled="disabled" :busy="busy"
                            @edit="emit('edit', $event)" @archive="emit('archive', $event)" />
                    </template>
                </CardMatrix>
                <div v-else class="symbol-section__cards symbol-list--inline">
                    <SymbolLibraryCard v-for="item in family ? family.items : section.items" :key="item.asset.id"
                        :item="item" :catalog="catalog" variant="inline" :selected="item.asset.code === selectedCode"
                        :disabled="disabled" :busy="busy" @edit="emit('edit', $event)"
                        @archive="emit('archive', $event)" />
                </div>
            </template>
        </section>
    </div>
    <ElEmpty v-else :description="emptyDescription" :image-size="32" />
</template>

<style scoped>
.symbol-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
}

.symbol-list--inline {
    gap: 4px;
}

.symbol-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
}

/* 小节头：分类是「标题」，设备族是「子标题」，靠字号与缩进区分层级而不是靠缩进条。 */
.symbol-section__title,
.symbol-section__subtitle {
    display: flex;
    align-items: baseline;
    gap: 6px;
    margin: 0;
    min-width: 0;
}

.symbol-section__title {
    padding-bottom: 3px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    font-size: 12px;
    font-weight: 600;
    color: var(--el-text-color-regular);
}

.symbol-section__subtitle {
    padding-left: 2px;
    font-size: 11px;
    font-weight: 500;
    color: var(--el-text-color-secondary);
}

.symbol-section__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.symbol-section__count {
    flex: 0 0 auto;
    color: var(--el-text-color-placeholder);
    font: 10px/1 ui-monospace, monospace;
}

.symbol-section__cards {
    min-width: 0;
}

/* 平铺（inline，画布侧栏）：一行一条，紧凑排。 */
.symbol-section__cards.symbol-list--inline {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

/* 分栏选中：左侧点了哪个图元，右侧卡片就用主色边框标出来。 */
.symbol-section__cards :deep(.content-card.is-selected) {
    border-color: var(--el-color-primary);
    box-shadow: 0 0 0 1px var(--el-color-primary) inset;
}
</style>
