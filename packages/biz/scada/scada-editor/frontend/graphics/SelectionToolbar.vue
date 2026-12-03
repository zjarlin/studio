<script setup lang="ts">
import type { DrawingDecoration } from '@scada-kernel/graphics/decoration.d.mts'
import {
    decorationSectionOn,
    rotateBy,
    scaleBy,
    toggleDecorationSection
} from '@scada-kernel/graphics/selection-edit.mjs'
import type { SymbolState } from '@zjarlin/canvas-kernel/catalog/catalog'
import { ElButton } from 'element-plus'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages.ts'
import StateSwatches from './StateSwatches.vue'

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
// 装饰段取值就地内联：它依赖这一行常量，属于组件私有派生类型，不值得单开一份类型文件。
const sections = ['background', 'border', 'shadow'] as const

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

function toggleSection(section: (typeof sections)[number]) {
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
        <ElButton class="selection-button" text size="small" :aria-pressed="hidden" :disabled="!editing"
            :title="hidden ? t('selectionBar.show') : t('selectionBar.hide')"
            :aria-label="hidden ? t('selectionBar.show') : t('selectionBar.hide')" @click="toggleHidden">
            {{ hidden ? '◌' : '◉' }}
        </ElButton>
        <ElButton class="selection-button" text size="small" :disabled="!editing" :title="t('selectionBar.rotateLeft')"
            :aria-label="t('selectionBar.rotateLeft')" @click="rotate(-90)">
            ↺
        </ElButton>
        <ElButton class="selection-button" text size="small" :disabled="!editing" :title="t('selectionBar.rotateRight')"
            :aria-label="t('selectionBar.rotateRight')" @click="rotate(90)">
            ↻
        </ElButton>
        <ElButton class="selection-button" text size="small" :disabled="!editing" :title="t('selectionBar.shrink')"
            :aria-label="t('selectionBar.shrink')" @click="scale(0.8)">
            −
        </ElButton>
        <ElButton class="selection-button" text size="small" :disabled="!editing" :title="t('selectionBar.enlarge')"
            :aria-label="t('selectionBar.enlarge')" @click="scale(1.25)">
            +
        </ElButton>
        <span class="selection-divider" aria-hidden="true" />
        <ElButton v-for="section in sections" :key="section" class="selection-button" text size="small"
            :class="{ 'is-active': decorationSectionOn(selection.decoration, section) }"
            :aria-pressed="decorationSectionOn(selection.decoration, section)" :disabled="!editing"
            :title="t('selectionBar.' + section)" :aria-label="t('selectionBar.' + section)"
            @click="toggleSection(section)">
            {{ t('selectionBar.' + section) }}
        </ElButton>
        <span class="selection-divider" aria-hidden="true" />
        <!-- 图元换状态、基本形状换填充：同一位置两种语义，但状态色块与属性面板共用同一个组件。 -->
        <StateSwatches v-if="paletteMode === 'state'" :state="selection.state" :disabled="!editing" @pick="pickState" />
        <span v-else class="selection-swatches" role="group" :aria-label="t('selectionBar.color')">
            <ElButton v-for="fill in fillSwatches" :key="fill" class="selection-swatch"
                :class="{ 'is-active': activeFill === fill }" :aria-pressed="activeFill === fill" :disabled="!editing"
                :style="{ '--swatch-color': fill }" :title="fill" :aria-label="fill" @click="pickFill(fill)" />
        </span>
        <span class="selection-divider" aria-hidden="true" />
        <ElButton class="selection-button is-strong" text size="small" :title="t('selectionBar.properties')"
            @click="emit('openProperties', 'basic')">
            {{ t('selectionBar.properties') }}
        </ElButton>
    </div>
</template>

<style scoped src="./selection-bar.css" />
