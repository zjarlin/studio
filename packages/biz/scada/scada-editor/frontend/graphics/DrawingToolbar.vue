<script setup lang="ts">
import { SHAPE_KINDS, type DrawingScene, type ShapeKind } from '@scada-kernel/graphics/scene.mjs'
import type { Component } from 'vue'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { graphicsMessages } from './messages'

defineProps<{
    managed: boolean
    editing: boolean
    canUndo: boolean
    canRedo: boolean
    connecting: boolean
    canCopy: boolean
    canRemove: boolean
    scene: DrawingScene
    contributions: Component[]
    /** 嵌入式宿主（IDE/CAD 布局）：全部工具压成一行，窄屏横向滚动而不是换行吃画布高度。 */
    compact?: boolean
    propertyTab?: string
    propertiesOpen?: boolean
}>()

const emit = defineEmits<{
    openProperties: [tab: string]
    edit: []
    preview: []
    undo: []
    redo: []
    connect: []
    dataConnections: []
    duplicate: []
    remove: []
    fit: []
    zoomIn: []
    zoomOut: []
    commands: []
    addShape: [kind: ShapeKind]
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

// 紧凑布局里形状工具收进一个下拉：8 个独立按钮在嵌入式后台里会占掉半行宽度，
// 而插入形状本质是一次性动作，不需要常驻按钮。非紧凑布局保持原有按钮组。
const shape = ref<ShapeKind | ''>('')

const insertShape = () => {
    if (!shape.value) {
        return
    }
    emit('addShape', shape.value)
    shape.value = ''
}
</script>

<template>
    <div class="drawing-toolbar" :class="{ compact }">
        <component v-for="(component, index) in contributions" :key="index" :is="component" :scene="scene"
            :editing="editing" />
        <div v-if="editing" class="tool-group property-tools" :aria-label="t('properties')">
            <button v-for="tab in ['capabilities', 'color', 'motion', 'basic', 'geometry']" :key="tab" type="button"
                :disabled="!canCopy" :class="{ active: propertiesOpen && propertyTab === tab }"
                :aria-pressed="propertiesOpen && propertyTab === tab" @click="emit('openProperties', tab)">
                {{ t('tabs.' + tab) }}
            </button>
        </div>
        <div v-if="!managed" class="tool-group">
            <button type="button" :class="{ active: editing }" @click="emit('edit')">
                {{ t('edit') }}
            </button>
            <button type="button" :class="{ active: !editing }" @click="emit('preview')">
                {{ t('preview') }}
            </button>
        </div>
        <div class="tool-group">
            <button type="button" :class="{ active: connecting }" :aria-pressed="connecting" :disabled="!editing"
                :title="t('connectHint')" @click="emit('connect')">
                {{ t(connecting ? 'connecting' : 'connect') }}
            </button>
            <button v-if="editing" type="button" data-testid="fbd-connections" @click="emit('dataConnections')">{{
                t('dataConnections') }}</button>
            <button type="button" :disabled="!canCopy || !editing" @click="emit('duplicate')">
                {{ t('copy') }}
            </button>
            <button type="button" class="danger" :disabled="!canRemove || !editing" @click="emit('remove')">
                {{ t('remove') }}
            </button>
        </div>
        <div class="tool-group">
            <button type="button" :disabled="!canUndo || !editing" :title="t('undo')" :aria-label="t('undo')"
                @click="emit('undo')">
                {{ t('undo') }}
            </button>
            <button type="button" :disabled="!canRedo || !editing" :title="t('redo')" :aria-label="t('redo')"
                @click="emit('redo')">
                {{ t('redo') }}
            </button>
        </div>
        <div class="tool-group">
            <button type="button" @click="emit('fit')">{{ t('fit') }}</button>
            <button type="button" @click="emit('zoomOut')">{{ t('zoomOut') }}</button>
            <button type="button" @click="emit('zoomIn')">{{ t('zoomIn') }}</button>
            <button type="button" :disabled="!editing" @click="emit('commands')">
                {{ t('commands') }}
            </button>
        </div>
        <div v-if="!compact" class="tool-group" :aria-label="t('shapes.title')">
            <button v-for="kind in SHAPE_KINDS" :key="kind" type="button" :disabled="!editing" :draggable="editing"
                @dragstart="$event.dataTransfer?.setData('application/x-scada-shape', kind)"
                @click="emit('addShape', kind)">
                {{ t('shapes.' + kind) }}
            </button>
        </div>
        <div v-else class="tool-group" :aria-label="t('shapes.title')">
            <select v-model="shape" class="shape-select" :aria-label="t('shapes.title')" :title="t('shapes.title')"
                :disabled="!editing" @change="insertShape">
                <option value="">{{ t('shapes.title') }}</option>
                <option v-for="kind in SHAPE_KINDS" :key="kind" :value="kind">
                    {{ t('shapes.' + kind) }}
                </option>
            </select>
        </div>
    </div>
</template>

<style scoped>
.drawing-toolbar,
.drawing-toolbar * {
    box-sizing: border-box;
}

.drawing-toolbar {
    min-height: 36px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border-bottom: 1px solid var(--edge);
    background: var(--scada-bg-toolbar);
    flex-wrap: wrap;
}

.drawing-toolbar button {
    border: 1px solid var(--scada-edge-soft);
    border-radius: 5px;
    background: var(--scada-button-bg);
    color: var(--scada-button-text);
    padding: 7px 10px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    transition:
        background 0.15s,
        border-color 0.15s;
    white-space: nowrap;
}

.drawing-toolbar button:hover:not(:disabled) {
    background: var(--scada-button-hover);
    border-color: var(--scada-accent-border-strong);
    color: var(--scada-text);
}

.drawing-toolbar button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
}

.drawing-toolbar button:disabled {
    opacity: 0.38;
    cursor: not-allowed;
}

.tool-group {
    display: flex;
    flex-wrap: wrap;
    min-width: 0;
    gap: 4px;
    padding-right: 8px;
    border-right: 1px solid var(--scada-edge);
}

.tool-group:last-child {
    border: 0;
    padding: 0;
}

.tool-group button {
    padding: 5px 7px;
    border-color: transparent;
    background: transparent;
}

.tool-group button.active {
    background: var(--scada-bg-active);
}

.drawing-toolbar button.danger {
    color: var(--scada-danger);
}

/* 紧凑（嵌入式 CAD）布局：一行工具 + 横向滚动，把高度还给画布。 */
.drawing-toolbar.compact {
    min-height: 36px;
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: thin;
    gap: 4px;
    padding: 3px 8px;
}

.drawing-toolbar.compact .tool-group {
    flex: 0 0 auto;
    flex-wrap: nowrap;
}

.drawing-toolbar.compact .tool-group:last-child {
    padding-right: 2px;
}

/* 窄屏横向滚动条默认是 15px 高的系统滚动条，会白吃掉一行按钮的视觉高度；
   这里压成 4px 半透明细条，滚动能力保留但不抢注意力。 */
.drawing-toolbar.compact::-webkit-scrollbar {
    height: 4px;
}

.drawing-toolbar.compact::-webkit-scrollbar-thumb {
    border-radius: 2px;
    background: var(--scada-edge, #ffffff18);
}

.drawing-toolbar.compact::-webkit-scrollbar-track {
    background: transparent;
}

.shape-select {
    border: 1px solid var(--scada-edge-soft);
    border-radius: 5px;
    background: var(--scada-button-bg);
    color: var(--scada-button-text);
    padding: 5px 7px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    max-width: 110px;
}
</style>
