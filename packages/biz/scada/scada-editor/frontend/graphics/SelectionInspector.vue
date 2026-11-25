<script setup lang="ts">
import { capabilityPatch } from '@scada-kernel/graphics/capabilities.mjs'
import type { DrawingDecoration } from '@scada-kernel/graphics/decoration.d.mts'
import { normalizeDecoration } from '@scada-kernel/graphics/decoration.mjs'
import { normalizeInspectorTab, type InspectorTab } from '@scada-kernel/graphics/inspector-tabs.mjs'
import type { DrawingNode, DrawingShape } from '@scada-kernel/graphics/scene.mjs'
import type { SymbolDefinition, SymbolState } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import type { PropertyContribution } from '@studio/common/components/canvas-kernel/frontend/plugin/types.mjs'
import { computed, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import CapabilityComposer from './CapabilityComposer.vue'
import DecorationEditor from './DecorationEditor.vue'
import EventBindingsEditor from './EventBindingsEditor.vue'
import InspectorTabs from './InspectorTabs.vue'
import { graphicsMessages } from './messages.ts'
import MotionBar from './MotionBar.vue'
import PropertyListEditor from './PropertyListEditor.vue'
import ShapeAppearanceRules from './ShapeAppearanceRules.vue'
import ShapeInputSection from './ShapeInputSection.vue'
import ShapeOutput from './ShapeOutput.vue'
import ShapeProperties from './ShapeProperties.vue'
import SourceComponentPropsEditor from './SourceComponentPropsEditor.vue'
import StateSwatches from './StateSwatches.vue'
import VisibilityConditionEditor from './VisibilityConditionEditor.vue'

// 选中对象的属性面板：一个 Tab 一屏，替代原来一路铺到底的抽屉式长表单。
// 页面只负责把「选中是谁 + 可用属性」传进来；改文档仍走上层的 update/updateShape。
const props = defineProps<{
    node?: DrawingNode
    shape?: DrawingShape
    definition?: SymbolDefinition
    properties: PropertyContribution[]
    editing: boolean
    apiAssets: { code: string; name: string }[]
    inspectorComponents: Component[]
    symbolLabel: (code: string) => string
    initialTab?: string
}>()

const emit = defineEmits<{
    selectTab: [tab: InspectorTab]
    update: [patch: Partial<DrawingNode>, coalesceKey?: string]
    updateShape: [patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>]
    decoration: [decoration: DrawingDecoration | undefined]
    setListProperty: [property: PropertyContribution, value: unknown[]]
    setProperty: [property: PropertyContribution, event: Event]
    fillCanvas: []
    exportSymbol: []
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const isNode = computed(() => Boolean(props.node))
const current = computed(() => props.node ?? props.shape)
const decoration = computed(() => current.value?.decoration)
const hidden = computed(() => current.value?.hidden === true)
// 形状的属性变化/输出/输入只在形状上出现，符号图元没有这些字段。
const hasShapeRuntime = computed(() => Boolean(props.shape))
const tab = computed(() => normalizeInspectorTab(props.initialTab))
function selectTab(value: string) {
    emit('selectTab', normalizeInspectorTab(value))
}
function toggleColor(enabled: boolean) {
    if (current.value) patch(capabilityPatch(current.value, 'color', enabled))
}
function setColor(event: Event) {
    setColorValue((event.target as HTMLInputElement).value)
}
function setColorValue(value: string) {
    if (!/^#[0-9a-fA-F]{6}$/.test(value)) return
    setDecoration(normalizeDecoration({ ...decoration.value, color: value }))
}

/** 两种对象共用的字段用同一入口写回，避免上层再判断一次类型。 */
function patch(values: Record<string, unknown>, coalesceKey?: string) {
    if (props.shape) {
        emit('updateShape', values as Partial<Omit<DrawingShape, 'id' | 'kind'>>)
        return
    }
    emit('update', values as Partial<DrawingNode>, coalesceKey)
}

/**
 * JSON 属性以格式化文本呈现：直接读配置，未配置时读默认值。
 * 解析失败不回写配置，输入框保留用户原文，由 setProperty 把错误报到面板。
 */
function jsonText(property: PropertyContribution): string {
    const value = props.node?.config?.[property.key] ?? property.default ?? null
    try {
        return JSON.stringify(value, null, 2)
    } catch {
        return ''
    }
}

function setDecoration(next: DrawingDecoration | undefined) {
    emit('decoration', next)
}

/** 状态与工具条同一个入口：写回 node.state，画布随即换一档强调色。 */
function pickState(state: SymbolState) {
    patch({ state })
}
</script>

<template>
    <div class="selection-inspector">
        <p class="selected-kind">
            {{ isNode ? symbolLabel(node!.symbol) : t('shapes.' + shape!.kind) }}
        </p>
        <InspectorTabs :tab="tab" @select="selectTab" />

        <div v-if="tab === 'capabilities'" class="inspector-body">
            <CapabilityComposer :object="current!" :editing="editing" @patch="patch" @open="selectTab" />
        </div>
        <div v-else-if="tab === 'color'" class="inspector-body">
            <!-- 状态就是「换哪一档强调色」：放在颜色页首行，与工具条同一组色块。 -->
            <div v-if="isNode" class="inspector-field">
                <span class="inspector-label">{{ t('state') }}</span>
                <StateSwatches :state="node!.state" :disabled="!editing" @pick="pickState" />
                <span class="inspector-value">{{ t('states.' + node!.state) }}</span>
            </div>
            <p v-if="isNode" class="inspector-hint">{{ t('stateHint') }}</p>
            <label class="inspector-toggle">
                <input type="checkbox" :checked="Boolean(decoration?.color)" :disabled="!editing"
                    @change="toggleColor(($event.target as HTMLInputElement).checked)" />
                {{ t('capabilities.colorOverrideEnable') }}
            </label>
            <label v-if="decoration?.color">
                {{ t('capabilities.colorValue') }}
                <input type="color" :value="decoration.color" :disabled="!editing" @input="setColor" />
                <input type="text" :aria-label="t('capabilities.colorValue')" :value="decoration.color" maxlength="7"
                    placeholder="#38bdf8" :disabled="!editing" @change="setColor" />
            </label>
            <p class="inspector-hint">{{ t('capabilities.colorHint') }}</p>
        </div>
        <div v-else-if="tab === 'geometry'" class="inspector-body">
            <ShapeProperties v-if="shape" section="geometry" :shape="shape" :editing="editing" :t="t"
                @update="emit('updateShape', $event)" />
            <div v-if="isNode" class="position-fields">
                <label>X<input type="number" :value="current!.x" :disabled="!editing"
                        @change="patch({ x: Number(($event.target as HTMLInputElement).value) })" /></label>
                <label>Y<input type="number" :value="current!.y" :disabled="!editing"
                        @change="patch({ y: Number(($event.target as HTMLInputElement).value) })" /></label>
            </div>
            <div v-if="isNode" class="position-fields">
                <label>{{ t('scale')
                }}<input type="number" min="0.25" max="8" step="0.1" :value="current!.scale" :disabled="!editing"
                        @change="patch({ scale: Number(($event.target as HTMLInputElement).value) })" /></label>
                <label>{{ t('rotation')
                }}<input type="number" min="-360" max="360" step="15" :value="current!.rotation"
                        :disabled="!editing"
                        @change="patch({ rotation: Number(($event.target as HTMLInputElement).value) })" /></label>
            </div>
            <!-- 铺满画布：几何量一次算清（x/y 归零 + 等比缩放），不新增第二份「尺寸」状态。 -->
            <div v-if="isNode" class="position-fields">
                <button type="button" class="fill-canvas" :disabled="!editing" @click="emit('fillCanvas')">
                    {{ t('fillCanvas') }}
                </button>
            </div>
            <p v-if="isNode" class="inspector-hint">{{ t('fillCanvasHint') }}</p>
        </div>
        <div v-else-if="tab === 'basic'" class="inspector-body">
            <p v-if="isNode && node!.symbol === 'fbd-source' && !node!.binding" class="inspector-hint"
                data-testid="fbd-source-hint">
                {{ t('fbdSourceHint') }}
            </p>
            <label v-if="isNode">
                {{ t('name') }}
                <input :value="node!.label" :disabled="!editing" maxlength="100"
                    @focus="($event.target as HTMLInputElement).select()"
                    @input="patch({ label: ($event.target as HTMLInputElement).value }, 'label:' + node!.id)" />
            </label>
            <blockquote v-else>
                <ShapeProperties section="appearance" :shape="shape!" :editing="editing" :t="t"
                    @update="emit('updateShape', $event)" />
            </blockquote>
            <label v-for="property in isNode ? properties : []" :key="property.key" class="property-item">
                {{ property.label }}
                <PropertyListEditor v-if="property.kind === 'list'" :property="property"
                    :value="(node!.config?.[property.key] ?? property.default) as unknown[]" :disabled="!editing"
                    @change="emit('setListProperty', property, $event)" />
                <!-- JSON 属性：结构拆不成固定字段，给一段可编辑的 JSON 文本；失焦时校验后写回。 -->
                <textarea v-else-if="property.kind === 'json'" class="property-json" spellcheck="false"
                    :readonly="!editing" :value="jsonText(property)" @change="emit('setProperty', property, $event)" />
                <select v-else-if="property.kind === 'select'" :value="node!.config?.[property.key] ?? property.default"
                    :disabled="!editing" @change="emit('setProperty', property, $event)">
                    <option v-for="option in property.options" :key="String(option.value)" :value="option.value"
                        :selected="String(option.value) === String(node!.config?.[property.key] ?? property.default)
                            ">
                        {{ option.label }}
                    </option>
                </select>
                <input v-else :type="property.kind === 'boolean'
                    ? 'checkbox'
                    : property.kind === 'binding' || property.kind === 'id'
                        ? 'text'
                        : property.kind
                    " :value="node!.config?.[property.key] ?? property.default"
                    :checked="Boolean(node!.config?.[property.key] ?? property.default)" :disabled="!editing"
                    @change="emit('setProperty', property, $event)" />
            </label>
            <component :is="component" v-for="(component, index) in inspectorComponents" :key="index" :node="node"
                :editing="editing" :update="(value: Partial<DrawingNode>) => emit('update', value)" />
            <!-- 单文件 Vue 与多文件源码包都能解析 defineProps：判据两处都写就必有一处漏（历史上只认 sourcePackage）。 -->
            <SourceComponentPropsEditor v-if="node && (definition?.html?.sourcePackage || definition?.html?.vueSource)"
                :node="node" :definition="definition" :editing="editing" @update="emit('update', $event)" />
            <div v-if="isNode && definition" class="port-summary">
                <span>{{ t('ports') }}</span><b>{{definition.ports.map((port) => port.id).join(' · ')}}</b>
            </div>
            <button v-if="isNode" type="button" class="export-symbol" @click="emit('exportSymbol')">
                {{ t('exportSymbol') }}
            </button>
        </div>

        <div v-else-if="tab === 'decoration'" class="inspector-body">
            <label class="inspector-toggle">
                <input type="checkbox" :checked="hidden" :disabled="!editing"
                    @change="patch({ hidden: ($event.target as HTMLInputElement).checked })" />
                {{ t('shapes.hiddenObject') }}
            </label>
            <p class="inspector-hint">{{ t('shapes.hiddenHint') }}</p>
            <DecorationEditor :decoration="decoration" :editing="editing" @update="setDecoration" />
        </div>

        <div v-else-if="tab === 'motion'" class="inspector-body">
            <p class="inspector-hint">{{ t('capabilities.motionHint') }}</p>
            <MotionBar :animations="current?.animations" :origin="current?.animationOrigin" :binding="current?.binding"
                :editing="editing" @update="patch($event)" />
        </div>

        <div v-else-if="tab === 'interaction'" class="inspector-body">
            <VisibilityConditionEditor :node="current!" :editing="editing" :update="patch" />
            <EventBindingsEditor :node="current!" :editing="editing" :update="patch" :api-assets="apiAssets" />
            <ShapeInputSection v-if="hasShapeRuntime" :input="shape!.input" :bound="Boolean(shape!.binding)"
                :editing="editing" :t="t" @update="emit('updateShape', { input: $event })" />
            <slot name="binding" :node="current" :update="patch" :editing="editing" />
        </div>

        <div v-else class="inspector-body">
            <ShapeAppearanceRules v-if="hasShapeRuntime" :rules="shape!.appearanceRules" :editing="editing" :t="t"
                @update="emit('updateShape', { appearanceRules: $event })" />
            <ShapeOutput v-if="hasShapeRuntime && shape!.kind === 'text' && shape!.binding" :output="shape!.output"
                :font-size="shape!.fontSize" :decimals="shape!.binding.decimals" :editing="editing" :t="t"
                @update="emit('updateShape', { output: $event })" />
            <p v-if="!hasShapeRuntime" class="inspector-hint">{{ t('shapes.decorationHint') }}</p>
        </div>
    </div>
</template>

<style scoped>
.selection-inspector {
    display: grid;
    gap: 8px;
}

.selected-kind {
    margin: 0;
    color: var(--scada-text-strong);
    font-size: 12px;
    font-weight: 600;
}

.inspector-body {
    display: grid;
    gap: 8px;
    min-height: 0;
}

.inspector-body :deep(blockquote) {
    margin: 0;
    display: grid;
    gap: 8px;
}

.inspector-body :deep(label) {
    display: grid;
    gap: 4px;
}

.inspector-toggle {
    display: flex !important;
    flex-direction: row !important;
    align-items: center;
    gap: 6px;
}

.property-json {
    min-height: 120px;
    padding: 6px 8px;
    border: 1px solid var(--scada-border, #2b3a46);
    border-radius: 4px;
    background: var(--scada-bg-sunken, #0b1218);
    color: var(--scada-text-strong, #d8e7f0);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.5;
    resize: vertical;
    white-space: pre;
}

.inspector-hint {
    margin: 0;
    color: var(--scada-text-dim);
    font-size: 12px;
}

/* 状态一行：标签 + 色块 + 当前状态名，横向排列，不跟表单其它字段抢一整行。 */
.inspector-field {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 24px;
}

.inspector-label {
    flex: 0 0 auto;
    color: var(--scada-text-strong);
    font-size: 12px;
}

.inspector-value {
    flex: 1 1 auto;
    overflow: hidden;
    color: var(--scada-text-muted);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.position-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
}

.fill-canvas {
    grid-column: 1 / -1;
    border: 1px solid var(--scada-border);
    border-radius: 4px;
    background: var(--scada-bg-input);
    color: var(--scada-text-strong);
    padding: 6px 10px;
    cursor: pointer;
}

.fill-canvas:disabled {
    cursor: not-allowed;
    opacity: 0.6;
}

.inspector-body input[type='color'] {
    height: 38px;
    padding: 4px;
}
</style>
