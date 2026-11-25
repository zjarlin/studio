<script setup lang="ts">
import type { PaletteEntry, PaletteGroup } from '@scada-kernel/graphics/palette.mjs'
import SymbolPreview from '@scada-symbols/graphics/SymbolPreview.vue'
import type { SymbolDefinition } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

// 横向图元工具条：分类下拉 + 搜索 + 一行可滚动的图元卡片。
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
const entries = computed<PaletteEntry[]>(() =>
    props.groups
        .filter((group) => !props.activeCategory || group.name === props.activeCategory)
        .flatMap((group) => group.entries)
)
</script>

<template>
    <section class="symbol-toolbar" :aria-label="t('library')">
        <span class="symbol-toolbar-title">{{ t('systemLibrary') }}</span>
        <select class="symbol-category" :value="activeCategory" :aria-label="t('paletteCountsHint')"
            @change="emit('select', ($event.target as HTMLSelectElement).value)">
            <option value="">{{ t('all') }} ({{ total }})</option>
            <option v-for="name in options" :key="name" :value="name">{{ name }}</option>
        </select>
        <input :value="filter" class="symbol-search" type="search" :placeholder="t('search')" :aria-label="t('search')"
            @input="emit('update:filter', ($event.target as HTMLInputElement).value)" />
        <div class="symbol-strip" role="group" :aria-label="t('library')">
            <button v-for="item in entries" :key="item.code" class="symbol-card" type="button" :draggable="editing"
                :disabled="!editing" :data-symbol="item.code" :title="item.label"
                @dragstart="emit('drag', $event, item.code)" @click="emit('add', item.code)">
                <SymbolPreview :code="item.code" :catalog="catalog" />
                <span>{{ item.label }}</span>
            </button>
            <p v-if="!entries.length" class="muted">{{ t('noResults') }}</p>
        </div>
        <span v-if="activeCategory" class="symbol-toolbar-summary">{{ summary }}</span>
        <button v-if="collapsible" type="button" class="palette-collapse" :aria-label="t('collapsePalette')"
            :title="t('collapsePalette')" @click="emit('collapse')">
            «
        </button>
    </section>
</template>

<style scoped src="./symbol-toolbar.css" />
