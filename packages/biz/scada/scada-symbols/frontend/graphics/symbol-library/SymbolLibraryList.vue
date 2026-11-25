<script setup lang="ts">
import type { SymbolDefinition } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import CardMatrix from '@ui-kit/components/high-level/card-matrix/CardMatrix.vue'
import ContentCard from '@ui-kit/components/high-level/content-card/ContentCard.vue'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { nextTick, ref, watch } from 'vue'
import SymbolPreview from '../SymbolPreview.vue'

// 只展示与发事件：排序、分类和保存规则都在 use-symbol-library 里。
// 每张卡片只有「编辑 / 归档」：编辑即绘制，图元不再分成元数据与几何两个入口。
const props = withDefaults(
    defineProps<{
        items: {
            asset: ScadaResource
            category: string
            runtime?: boolean
            html?: boolean
        }[]
        catalog: SymbolDefinition[]
        disabled?: boolean
        busy?: boolean
        /** inline：画布侧栏的紧凑行；page：图元工坊的卡片网格。 */
        variant?: 'inline' | 'page'
        /** 左侧分栏选中的条目：在右侧列表里高亮同一条并滚到可见处。 */
        selectedCode?: string
    }>(),
    { variant: 'inline', selectedCode: '' }
)
const emit = defineEmits<{
    edit: [asset: ScadaResource]
    archive: [asset: ScadaResource]
}>()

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
    <component :is="variant === 'page' ? CardMatrix : 'div'" v-if="items.length" :ref="setRoot" class="symbol-list"
        :class="`symbol-list--${variant}`">
        <ContentCard v-for="item in items" :key="item.asset.id" :compact="variant === 'inline'"
            :class="{ 'is-selected': item.asset.code === selectedCode }" :data-asset-code="item.asset.code">
            <template #preview>
                <div class="symbol-list__preview">
                    <SymbolPreview :code="item.asset.code" :catalog="catalog" />
                </div>
            </template>
            <div class="symbol-list__meta">
                <strong :title="item.asset.name">{{ item.asset.name }}</strong>
                <small>
                    <span class="symbol-list__category">{{ item.category }}</span>
                    <span v-if="item.runtime" class="symbol-badge">{{ item.html ? 'HTML' : '模板' }}</span>
                </small>
            </div>
            <template #actions>
                <div class="symbol-list__actions">
                    <ElButton link :disabled="disabled || busy" @click="emit('edit', item.asset)">编辑</ElButton>
                    <ElButton link type="danger" :disabled="disabled || busy" @click="emit('archive', item.asset)">归档
                    </ElButton>
                </div>
            </template>
        </ContentCard>
    </component>
    <ElEmpty v-else description="尚未导入全局图元" :image-size="32" />
</template>

<style scoped>
.symbol-list--inline {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

/* 分栏选中：左侧点了哪个图元，右侧卡片就用主色边框标出来。 */
.symbol-list :deep(.content-card.is-selected) {
    border-color: var(--el-color-primary);
    box-shadow: 0 0 0 1px var(--el-color-primary) inset;
}

.symbol-list__preview {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 3px;
    background: #0f1b28;
    overflow: hidden;
}

.symbol-list__preview :deep(svg) {
    width: 22px;
    height: 22px;
}

.symbol-list__meta {
    min-width: 0;
    display: grid;
}

.symbol-list__meta strong,
.symbol-list__meta small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.symbol-list__meta strong {
    font-size: 11px;
    font-weight: 500;
}

.symbol-list__meta small {
    color: var(--el-text-color-secondary);
    font-size: 9px;
}

.symbol-list__actions {
    display: flex;
    align-items: center;
    gap: 2px;
}

.symbol-list__actions .el-button {
    padding: 2px;
    font-size: 10px;
}

.symbol-badge {
    display: inline-block;
    margin-left: 4px;
    padding: 0 4px;
    border-radius: 3px;
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
    font-size: 9px;
}

.symbol-list--page .symbol-list__preview {
    width: 100%;
    height: 100%;
    padding: 14px;
    box-sizing: border-box;
}

.symbol-list--page .symbol-list__preview :deep(svg) {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
}

.symbol-list--page .symbol-list__preview :deep(img) {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
}

.symbol-list--page .symbol-list__meta {
    gap: 2px;
}

.symbol-list--page .symbol-list__meta strong {
    font-size: 12px;
    font-weight: 600;
}

.symbol-list--page .symbol-list__meta small {
    font-size: 10px;
}

.symbol-list--page .symbol-list__actions {
    justify-content: flex-end;
}

.symbol-list--page .symbol-list__actions .el-button {
    font-size: 11px;
}
</style>
