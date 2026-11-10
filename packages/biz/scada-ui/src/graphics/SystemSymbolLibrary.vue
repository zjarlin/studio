<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { SymbolDefinition } from './catalog.mjs'
import type { PaletteGroup } from './palette.d.mts'
import SymbolPreview from './SymbolPreview.vue'
import { graphicsMessages } from './messages'

const props = defineProps<{
  groups: PaletteGroup[]
  catalog: SymbolDefinition[]
  total: number
  activeCategory: string
  filter: string
  expandedCategories: string[]
  summary: string
  editing: boolean
  collapsible: boolean
}>()

const emit = defineEmits<{
  'update:filter': [value: string]
  select: [category: string]
  toggle: [category: string]
  add: [code: string]
  drag: [event: DragEvent, code: string]
  collapse: []
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

function isExpanded(name: string) {
  return Boolean(props.filter.trim()) || props.expandedCategories.includes(name)
}
</script>

<template>
  <section class="system-library" :aria-label="t('library')">
    <div class="palette-heading">
      <h2>
        {{ t('systemLibrary') }}
        <span class="level-tag">{{ t('systemLevel') }}</span>
      </h2>
      <button
        v-if="collapsible"
        type="button"
        class="palette-collapse"
        :aria-label="t('collapsePalette')"
        :title="t('collapsePalette')"
        @click="emit('collapse')"
      >
        «
      </button>
    </div>
    <div class="palette-counts" :title="t('paletteCountsHint')">
      {{ t('total') }} {{ total }} | {{ summary }}
    </div>
    <input
      :value="filter"
      class="symbol-search"
      type="search"
      :placeholder="t('search')"
      :aria-label="t('search')"
      @input="emit('update:filter', ($event.target as HTMLInputElement).value)"
    />
    <div class="category-list palette-tree" role="tree" :aria-label="t('library')">
      <div class="category-row-wrap">
        <button
          type="button"
          class="category-row category-all"
          :class="{ active: !activeCategory }"
          :aria-pressed="!activeCategory"
          @click="emit('select', '')"
        >
          <span class="tree-caret" aria-hidden="true">
            <svg viewBox="0 0 10 10"><path d="M2 3.5 5 6.5 8 3.5" /></svg>
          </span>
          <span class="tree-label">{{ t('all') }}</span>
        </button>
        <span class="tree-count" aria-hidden="true">{{ total }}</span>
      </div>
      <div v-for="group in groups" :key="group.name" class="category-group">
        <div class="category-row-wrap">
          <button
            type="button"
            class="category-row"
            :class="{ active: activeCategory === group.name }"
            :aria-pressed="activeCategory === group.name"
            :aria-expanded="isExpanded(group.name)"
            @click="emit('toggle', group.name)"
          >
            <span class="tree-caret" :class="{ open: isExpanded(group.name) }" aria-hidden="true">
              <svg viewBox="0 0 10 10"><path d="M3 2 7 5 3 8" /></svg>
            </span>
            <span class="tree-label">{{ group.name }}</span>
          </button>
          <span class="tree-count" aria-hidden="true">{{ group.total }}</span>
        </div>
        <div
          v-if="activeCategory === '' || activeCategory === group.name"
          v-show="isExpanded(group.name)"
          class="symbol-list"
          role="group"
          :aria-label="group.name"
        >
          <button
            v-for="item in group.entries"
            :key="item.code"
            class="symbol-card"
            type="button"
            :draggable="editing"
            :disabled="!editing"
            :data-symbol="item.code"
            :title="item.label"
            @dragstart="emit('drag', $event, item.code)"
            @click="emit('add', item.code)"
          >
            <SymbolPreview :code="item.code" :catalog="catalog" />
            <span>{{ item.label }}</span>
          </button>
          <p v-if="!group.entries.length" class="muted">{{ t('noCategorySymbols') }}</p>
        </div>
      </div>
      <p v-if="!groups.length" class="muted">{{ t('noResults') }}</p>
    </div>
  </section>
</template>

<style scoped src="./system-symbol-library.css" />
