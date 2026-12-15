<script setup lang="ts">
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import ContentCard from '@zjarlin/ui-compose/content-card'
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
        selected?: boolean
        disabled?: boolean
        busy?: boolean
    }>(),
    { selected: false }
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
 * 事件挂在 `ContentCard` 的根元素上（Vue 的 attr / 事件透传），不额外包一层 DOM：
 * 包裹层要可点就得挂 `role="button"` / `tabindex`，而它里面已经有两个真按钮 ——
 * 容器再声明按钮语义会在无障碍树里形成嵌套可聚焦控件。键盘与读屏本来就走
 * 右下角那个真的「编辑」按钮，鼠标用户点卡片任意位置也都能打开。
 */
function activate() {
    if (props.disabled || props.busy) return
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
    <ContentCard class="symbol-card" :class="[
        { 'is-selected': selected, 'cursor-default': disabled || busy },
        selected ? 'border-primary! shadow-[inset_0_0_0_1px_var(--el-color-primary)]' : '',
        disabled || busy ? '' : 'cursor-pointer'
    ]" :data-asset-code="item.asset.code" @click="activate">
        <template #preview>
            <div
                class="symbol-list__preview box-border flex h-full w-full items-center justify-center overflow-hidden rounded-[3px] bg-[#0f1b28] p-[14px]">
                <SymbolPreview :code="item.asset.code" :catalog="catalog" />
            </div>
        </template>
        <div class="symbol-list__meta grid min-w-0 gap-[2px]">
            <strong class="overflow-hidden text-ellipsis whitespace-nowrap text-[12px] font-semibold"
                :title="item.asset.name">{{ item.asset.name }}</strong>
            <small class="overflow-hidden text-ellipsis whitespace-nowrap text-[10px] text-muted">
                <span class="symbol-list__category" :title="subtitle">{{ subtitle }}</span>
                <span v-if="item.runtime"
                    class="symbol-badge ml-[4px] inline-block rounded-[3px] bg-primary-light-9 px-[4px] text-[9px] text-primary">{{ item.html ? 'HTML' : '模板' }}</span>
            </small>
        </div>
        <template #actions>
            <!-- 动作区自己接管点击：不加 .stop 时点「归档」会先冒泡触发一次编辑。 -->
            <div class="symbol-list__actions flex items-center justify-end gap-[2px]" @click.stop @keydown.stop>
                <ElButton class="!p-[2px] !text-[11px]" link :disabled="disabled || busy"
                    @click="emit('edit', item.asset)">编辑</ElButton>
                <ElButton class="!p-[2px] !text-[11px]" link type="danger" :disabled="disabled || busy"
                    @click="emit('archive', item.asset)">
                    归档
                </ElButton>
            </div>
        </template>
    </ContentCard>
</template>

<style scoped>
.symbol-list__preview :deep(svg) {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
}

.symbol-list__preview :deep(img) {
    width: auto;
    height: auto;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
}
</style>
