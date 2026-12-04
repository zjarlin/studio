<script setup lang="ts">
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import ContentCard from '@ui-kit/components/high-level/content-card/ContentCard.vue'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { computed } from 'vue'
import SymbolPreview from '../SymbolPreview.vue'

// 图元工坊里的一张卡片：预览 / 名称与分类副标题 / 「编辑 · 归档」。
// 单独成文件是因为它同时出现在「平铺列表」与「按分类分组的小节」两种布局里 ——
// 复制一份卡片模板会让「加一个徽标」变成改两处。
const props = withDefaults(
    defineProps<{
        item: {
            asset: ScadaResource
            category: string
            categoryLabel?: string
            group?: string
            groupLabel?: string
            runtime?: boolean
            html?: boolean
        }
        catalog: SymbolDefinition[]
        /** inline：画布侧栏的紧凑行；page：图元工坊的卡片网格。 */
        variant?: 'inline' | 'page'
        selected?: boolean
        disabled?: boolean
        busy?: boolean
    }>(),
    { variant: 'inline', selected: false }
)
const emit = defineEmits<{
    edit: [asset: ScadaResource]
    archive: [asset: ScadaResource]
}>()

/**
 * 点卡片本体 = 编辑（打开图元编辑器）。
 *
 * 早先只有右下角那个 10px 的「编辑」小字能点，而预览图占了整块上半部分 ——
 * 用户的第一反应是点卡片，点完毫无反应，那一屏的抱怨就是这个。
 *
 * 只给 `page` 变体（工坊网格）：`inline` 是画布侧栏的一行（22px 高），
 * 点名称是想选中而不是想改图元，那里仍然只认按钮。
 *
 * 事件挂在 `ContentCard` 的根元素上（Vue 的 attr / 事件透传），不额外包一层 DOM：
 * 包裹层要可点就得挂 `role="button"` / `tabindex`，而它里面已经有两个真按钮 ——
 * 容器再声明按钮语义会在无障碍树里形成嵌套可聚焦控件。键盘与读屏本来就走
 * 右下角那个真的「编辑」按钮，鼠标用户点卡片任意位置也都能打开。
 */
function activate() {
    if (props.variant !== 'page' || props.disabled || props.busy) return
    emit('edit', props.item.asset)
}

/** 副标题：中文分类名（＋设备族）。原始键只作为未收录分类的兜底。 */
const subtitle = computed(() => {
    const item = props.item
    const category = item.categoryLabel || item.category
    const family = item.groupLabel || ''
    return family ? `${category} › ${family}` : category
})
</script>

<template>
    <ContentCard :compact="variant === 'inline'" class="symbol-card"
        :class="[`symbol-card--${variant}`, { 'is-selected': selected }]" :data-asset-code="item.asset.code"
        @click="activate">
        <template #preview>
            <div class="symbol-list__preview">
                <SymbolPreview :code="item.asset.code" :catalog="catalog" />
            </div>
        </template>
        <div class="symbol-list__meta">
            <strong :title="item.asset.name">{{ item.asset.name }}</strong>
            <small>
                <span class="symbol-list__category" :title="subtitle">{{ subtitle }}</span>
                <span v-if="item.runtime" class="symbol-badge">{{ item.html ? 'HTML' : '模板' }}</span>
            </small>
        </div>
        <template #actions>
            <!-- 动作区自己接管点击：不加 .stop 时点「归档」会先冒泡触发一次编辑。 -->
            <div class="symbol-list__actions" @click.stop @keydown.stop>
                <ElButton link :disabled="disabled || busy" @click="emit('edit', item.asset)">编辑</ElButton>
                <ElButton link type="danger" :disabled="disabled || busy" @click="emit('archive', item.asset)">
                    归档
                </ElButton>
            </div>
        </template>
    </ContentCard>
</template>

<style scoped>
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

/* page 变体：预览铺满卡片上半部分，名称更大一档。 */
.symbol-card--page .symbol-list__preview {
    width: 100%;
    height: 100%;
    padding: 14px;
    box-sizing: border-box;
}

.symbol-card--page .symbol-list__preview :deep(svg) {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
}

.symbol-card--page .symbol-list__preview :deep(img) {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
}

.symbol-card--page .symbol-list__meta {
    gap: 2px;
}

.symbol-card--page .symbol-list__meta strong {
    font-size: 12px;
    font-weight: 600;
}

.symbol-card--page .symbol-list__meta small {
    font-size: 10px;
}

.symbol-card--page .symbol-list__actions {
    justify-content: flex-end;
}

.symbol-card--page .symbol-list__actions .el-button {
    font-size: 11px;
}

/* 工坊网格整卡可点：给出可点的手型；禁用 / 保存中时收回，别让只读态看着能点。 */
.symbol-card--page {
    cursor: pointer;
}

.symbol-card--page:has(.el-button.is-disabled) {
    cursor: default;
}
</style>
