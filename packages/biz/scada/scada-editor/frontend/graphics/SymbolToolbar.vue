<script setup lang="ts">
import type { PaletteEntry, PaletteGroup } from '@scada-kernel/graphics/palette.mjs'
import SymbolPreview from '@scada-symbols/graphics/SymbolPreview.vue'
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import { ElButton, ElInput, ElOption, ElSelect } from 'element-plus'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

// 横向图元工具条：分类下拉与搜索上下堆叠，右侧是两行折行的图元卡片。
// 与竖向树共用同一份目录/筛选结果，只是换了一种排布，不复制分类逻辑。
const props = defineProps<{
    groups: PaletteGroup[]
    catalog: SymbolDefinition[]
    total: number
    activeCategory: string
    filter: string
    summary: string
    /** 全部分类的显示名（已本地化）：搜索命中 0 条时仍能切回别的分类。 */
    allCategories: string[]
    editing: boolean
    collapsible: boolean
}>()

const emit = defineEmits<{
    'update:filter': [value: string]
    select: [category: string]
    add: [code: string]
    drag: [event: DragEvent, code: string]
    collapse: []
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const options = computed(() => [...new Set(props.allCategories)])
/**
 * 「全部分类」在下拉里的取值。
 *
 * 不能用空串：`el-select` 把空串当作「没选」，会退回 placeholder，于是「全部 (13)」
 * 这一项永远显示不出来（原生 `<option value="">` 没有这个约束）。
 */
const ALL_CATEGORIES = '__all__'
function selectCategory(value: string | number | boolean | undefined) {
    // `el-select` 的 change 参数是 `string | number | boolean | undefined`；分类只有字符串，
    // 收口处窄化一次，避免模板里出现 `as`。
    if (typeof value !== 'string') return
    emit('select', value === ALL_CATEGORIES ? '' : value)
}
const entries = computed<PaletteEntry[]>(() =>
    props.groups
        .filter((group) => !props.activeCategory || group.name === props.activeCategory)
        .flatMap((group) => group.entries)
)
</script>

<template>
    <section class="symbol-toolbar" :aria-label="t('library')">
        <span class="symbol-toolbar-title">{{ t('systemLibrary') }}</span>
        <!-- 分类下拉与搜索框都是 Element Plus：图元条与属性面板同处一个工作台，
             两套控件外观并存会让人以为一半没接线（深色下原生 select 还会掉出白底弹层）。 -->
        <div class="symbol-filters">
            <ElSelect class="symbol-category" size="small" :model-value="activeCategory || ALL_CATEGORIES"
                :aria-label="t('paletteCountsHint')" popper-class="scada-select-popper" @change="selectCategory">
                <ElOption :value="ALL_CATEGORIES" :label="`${t('all')} (${total})`" />
                <ElOption v-for="name in options" :key="name" :value="name" :label="name" />
            </ElSelect>
            <ElInput class="symbol-search" size="small" :model-value="filter" clearable :placeholder="t('search')"
                :aria-label="t('search')" @update:model-value="emit('update:filter', $event)" />
        </div>
        <div class="symbol-strip" role="group" :aria-label="t('library')">
            <ElButton v-for="item in entries" :key="item.code" class="symbol-card" size="small" :draggable="editing"
                :disabled="!editing" :data-symbol="item.code" :title="item.label"
                @dragstart="emit('drag', $event, item.code)" @click="emit('add', item.code)">
                <SymbolPreview :code="item.code" :catalog="catalog" />
                <span>{{ item.label }}</span>
            </ElButton>
            <p v-if="!entries.length" class="muted">{{ t('noResults') }}</p>
        </div>
        <span v-if="activeCategory" class="symbol-toolbar-summary">{{ summary }}</span>
        <ElButton v-if="collapsible" class="palette-collapse" text size="small" :aria-label="t('collapsePalette')"
            :title="t('collapsePalette')" @click="emit('collapse')">
            «
        </ElButton>
    </section>
</template>

<style scoped src="./symbol-toolbar.css" />
