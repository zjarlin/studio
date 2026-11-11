<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { SYMBOL_STATES } from './catalog.mjs'
import type { SymbolState } from './catalog.mjs'
import {
  decorationSectionOn,
  rotateBy,
  scaleBy,
  toggleDecorationSection
} from './selection-edit.mjs'
import type { DrawingDecoration } from './decoration.d.mts'
import { graphicsMessages } from './messages'

// 画布上的高阶工具条：只描述「选中的是谁、能改哪些字段」，像素位置由父层按锚点算好。
// 因此组件自身不认识画布实例，纯 props → 语义事件，可独立渲染与测试。
const props = defineProps<{
  selection: {
    id: string
    kind: 'node' | 'shape'
    label: string
    rotation: number
    scale: number
    state?: SymbolState
    fill?: string
    hidden?: boolean
    decoration?: DrawingDecoration
  }
  editing: boolean
}>()

const emit = defineEmits<{
  patch: [patch: Record<string, unknown>]
  decoration: [decoration: DrawingDecoration | undefined]
  openProperties: [tab: string]
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const hidden = computed(() => props.selection.hidden === true)
const sections = ['background', 'border', 'shadow'] as const
type Section = (typeof sections)[number]

// 符号图元按调色板换状态，基本形状换填充色：同一个位置两种语义，但都只有一组可见色块。
const paletteMode = computed(() => (props.selection.kind === 'node' ? 'state' : 'fill'))
const fillSwatches = ['#1e3a5f', '#0f766e', '#7c2d12', '#4c1d95', '#334155', '#b91c1c']
const activeFill = computed(() => (props.selection.fill ?? '').toLowerCase())

function rotate(delta: number) {
  emit('patch', { rotation: rotateBy(props.selection.rotation, delta) })
}

function scale(factor: number) {
  emit('patch', { scale: scaleBy(props.selection.scale, factor) })
}

function toggleHidden() {
  emit('patch', { hidden: !hidden.value })
}

function toggleSection(section: Section) {
  emit('decoration', toggleDecorationSection(props.selection.decoration, section, !decorationSectionOn(props.selection.decoration, section)))
}

function pickState(state: SymbolState) {
  emit('patch', { state })
}

function pickFill(fill: string) {
  emit('patch', { fill, stroke: fill })
}
</script>

<template>
  <div class="selection-bar" role="toolbar" :aria-label="t('selectionBar.title')">
    <span class="selection-name" :title="selection.label">{{ selection.label }}</span>
    <span class="selection-divider" aria-hidden="true" />
    <button
      type="button"
      class="selection-button"
      :aria-pressed="hidden"
      :disabled="!editing"
      :title="hidden ? t('selectionBar.show') : t('selectionBar.hide')"
      :aria-label="hidden ? t('selectionBar.show') : t('selectionBar.hide')"
      @click="toggleHidden"
    >
      {{ hidden ? '◌' : '◉' }}
    </button>
    <button
      type="button"
      class="selection-button"
      :disabled="!editing"
      :title="t('selectionBar.rotateLeft')"
      :aria-label="t('selectionBar.rotateLeft')"
      @click="rotate(-90)"
    >
      ↺
    </button>
    <button
      type="button"
      class="selection-button"
      :disabled="!editing"
      :title="t('selectionBar.rotateRight')"
      :aria-label="t('selectionBar.rotateRight')"
      @click="rotate(90)"
    >
      ↻
    </button>
    <button
      type="button"
      class="selection-button"
      :disabled="!editing"
      :title="t('selectionBar.shrink')"
      :aria-label="t('selectionBar.shrink')"
      @click="scale(0.8)"
    >
      −
    </button>
    <button
      type="button"
      class="selection-button"
      :disabled="!editing"
      :title="t('selectionBar.enlarge')"
      :aria-label="t('selectionBar.enlarge')"
      @click="scale(1.25)"
    >
      +
    </button>
    <span class="selection-divider" aria-hidden="true" />
    <button
      v-for="section in sections"
      :key="section"
      type="button"
      class="selection-button"
      :class="{ active: decorationSectionOn(selection.decoration, section) }"
      :aria-pressed="decorationSectionOn(selection.decoration, section)"
      :disabled="!editing"
      :title="t('selectionBar.' + section)"
      :aria-label="t('selectionBar.' + section)"
      @click="toggleSection(section)"
    >
      {{ t('selectionBar.' + section).charAt(0) }}
    </button>
    <span class="selection-divider" aria-hidden="true" />
    <span class="selection-swatches" role="group" :aria-label="t('selectionBar.color')">
      <template v-if="paletteMode === 'state'">
        <button
          v-for="state in SYMBOL_STATES"
          :key="state"
          type="button"
          class="selection-swatch"
          :class="['is-' + state, { active: selection.state === state }]"
          :aria-pressed="selection.state === state"
          :disabled="!editing"
          :title="t('states.' + state)"
          :aria-label="t('states.' + state)"
          @click="pickState(state)"
        />
      </template>
      <template v-else>
        <button
          v-for="fill in fillSwatches"
          :key="fill"
          type="button"
          class="selection-swatch"
          :class="{ active: activeFill === fill }"
          :aria-pressed="activeFill === fill"
          :disabled="!editing"
          :style="{ background: fill }"
          :title="fill"
          :aria-label="fill"
          @click="pickFill(fill)"
        />
      </template>
    </span>
    <span class="selection-divider" aria-hidden="true" />
    <button
      type="button"
      class="selection-button is-strong"
      :title="t('selectionBar.properties')"
      @click="emit('openProperties', 'basic')"
    >
      {{ t('selectionBar.properties') }}
    </button>
  </div>
</template>

<style scoped src="./selection-bar.css" />
