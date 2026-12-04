<script setup lang="ts">
import { capabilityPatch } from '@scada-kernel/graphics/capabilities.mjs'
import type { DrawingDecoration } from '@scada-kernel/graphics/decoration.d.mts'
import { normalizeDecoration } from '@scada-kernel/graphics/decoration.mjs'
import { normalizeInspectorTab, type InspectorTab } from '@scada-kernel/graphics/inspector-tabs.mjs'
import type { DrawingNode, DrawingShape } from '@scada-kernel/graphics/scene.mjs'
import type { SymbolDefinition, SymbolState } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { PropertyContribution } from '@zjarlin/canvas-kernel/plugin/types'
import { ElButton, ElColorPicker, ElOption, ElSelect, ElSwitch } from 'element-plus'
import { computed, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import CapabilityComposer from './CapabilityComposer.vue'
import DecorationEditor from './DecorationEditor.vue'
import EventBindingsEditor from './EventBindingsEditor.vue'
import InspectorTabs from './InspectorTabs.vue'
import { graphicsMessages } from './messages.ts'
import MotionBar from './MotionBar.vue'
import IdentifierInput from './IdentifierInput.vue'
import PanelInput from './PanelInput.vue'
import PropertyListEditor from './PropertyListEditor.vue'
import ShapeAppearanceRules from './ShapeAppearanceRules.vue'
import ShapeInputSection from './ShapeInputSection.vue'
import ShapeOutput from './ShapeOutput.vue'
import ShapeProperties from './ShapeProperties.vue'
import SourceComponentPropsEditor from './SourceComponentPropsEditor.vue'
import StateSwatches from './StateSwatches.vue'
import VisibilityConditionEditor from './VisibilityConditionEditor.vue'
import type { ScadaAssetChoice } from './types.ts'

// 选中对象的属性面板：一个 Tab 一屏，替代原来一路铺到底的抽屉式长表单。
// 页面只负责把「选中是谁 + 可用属性」传进来；改文档仍走上层的 update/updateShape。
const props = defineProps<{
    node?: DrawingNode
    shape?: DrawingShape
    definition?: SymbolDefinition
    properties: PropertyContribution[]
    editing: boolean
    apiAssets: ScadaAssetChoice[]
    /**
     * 画面 / 流程 / 脚本资产：交互页的动作字段按这三份候选渲染成下拉。
     * 必填（可为空数组）而不是可选：漏接线时类型检查会直接报，不会静默退回手填——
     * 那正是「作者不知道有哪些 key」的老问题。
     */
    screens: ScadaAssetChoice[]
    flows: ScadaAssetChoice[]
    scripts: ScadaAssetChoice[]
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
    /**
     * 属性值已经按控件类型归一化（数字是 number、开关是 boolean、JSON 是原文），
     * 解析与校验留在宿主：组件只负责「用户改成了什么」，不重复实现落盘规则。
     */
    setProperty: [property: PropertyContribution, value: unknown]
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
function setColor(value: string) {
    setColorValue(value)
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
/** 下拉属性的当前值：只保留 `el-option` 能承载的标量，其余按「未选」处理。 */
function selectValue(property: PropertyContribution): string | number | boolean {
    const value = props.node?.config?.[property.key] ?? property.default
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
        ? value
        : ''
}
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
                <ElSwitch size="small" :model-value="Boolean(decoration?.color)" :disabled="!editing"
                    :aria-label="t('capabilities.colorOverrideEnable')"
                    @update:model-value="(value: string | number | boolean) => toggleColor(value === true)" />
                {{ t('capabilities.colorOverrideEnable') }}
            </label>
            <label v-if="decoration?.color">
                {{ t('capabilities.colorValue') }}
                <span class="color-row">
                    <ElColorPicker :aria-label="t('capabilities.colorValue')" :model-value="decoration.color"
                        :disabled="!editing" size="small" @change="(value: string | null) => value && setColor(value)" />
                    <PanelInput :aria-label="t('capabilities.colorValue')" :model-value="decoration.color"
                        :maxlength="7" placeholder="#38bdf8" :disabled="!editing" @change="setColor" />
                </span>
            </label>
            <p class="inspector-hint">{{ t('capabilities.colorHint') }}</p>
        </div>
        <div v-else-if="tab === 'geometry'" class="inspector-body">
            <ShapeProperties v-if="shape" section="geometry" :shape="shape" :editing="editing" :t="t"
                @update="emit('updateShape', $event)" />
            <div v-if="isNode" class="position-fields">
                <label>X<PanelInput type="number" aria-label="X" :model-value="String(current!.x)"
                        :disabled="!editing"
                        @change="(value: string) => patch({ x: Number(value) })" /></label>
                <label>Y<PanelInput type="number" aria-label="Y" :model-value="String(current!.y)"
                        :disabled="!editing"
                        @change="(value: string) => patch({ y: Number(value) })" /></label>
            </div>
            <div v-if="isNode" class="position-fields">
                <label>{{ t('scale')
                }}<PanelInput type="number" min="0.25" max="8" step="0.1" :aria-label="t('scale')"
                        :model-value="String(current!.scale)" :disabled="!editing"
                        @change="(value: string) => patch({ scale: Number(value) })" /></label>
                <label>{{ t('rotation')
                }}<PanelInput type="number" min="-360" max="360" step="15" :aria-label="t('rotation')"
                        :model-value="String(current!.rotation)" :disabled="!editing"
                        @change="(value: string) => patch({ rotation: Number(value) })" /></label>
            </div>
            <!-- 铺满画布：几何量一次算清（x/y 归零 + 等比缩放），不新增第二份「尺寸」状态。 -->
            <div v-if="isNode" class="position-fields">
                <ElButton class="fill-canvas" :disabled="!editing" @click="emit('fillCanvas')">
                    {{ t('fillCanvas') }}
                </ElButton>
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
                <!-- 名称逐字提交：画布标题要跟着改，撤销靠合并键压成一步。 -->
                <PanelInput :model-value="node!.label ?? ''" :disabled="!editing" :maxlength="100"
                    :aria-label="t('name')" immediate select-on-focus
                    @change="(value: string) => patch({ label: value }, 'label:' + node!.id)" />
            </label>
            <blockquote v-else>
                <ShapeProperties section="appearance" :shape="shape!" :editing="editing" :t="t"
                    @update="emit('updateShape', $event)" />
            </blockquote>
            <label v-for="property in isNode ? properties.filter(p => p.key !== 'modelStateKey') : []" :key="property.key" class="property-item">
                {{ property.label }}
                <PropertyListEditor v-if="property.kind === 'list'" :property="property" :screens="screens" :source="String(node!.config?.source ?? 'product')" :node-id="node!.id"
                    :value="(node!.config?.[property.key] ?? property.default) as unknown[]" :disabled="!editing"
                    @change="emit('setListProperty', property, $event)" />
                <!-- JSON 属性：结构拆不成固定字段，给一段可编辑的 JSON 文本；失焦时校验后写回。 -->
                <PanelInput v-else-if="property.kind === 'json'" class="property-json" type="textarea" :rows="8"
                    :aria-label="property.label" :model-value="jsonText(property)" :readonly="!editing"
                    @change="(value: string) => emit('setProperty', property, value)" />
                <!-- `PropertyContribution.default` 是 `unknown`（列表、JSON 都可能用它），
                     而 `el-select` 的 model-value 只收基础标量。下拉属性按声明收敛成
                     「选项值 / 空」两种形态：非标量的默认值本来就不会出现在 select 选项里。 -->
                <ElSelect v-else-if="property.kind === 'select'" :model-value="selectValue(property)"
                    :disabled="!editing" :aria-label="property.label" popper-class="scada-select-popper"
                    @change="(value: string | number | boolean | undefined) => emit('setProperty', property, value)">
                    <ElOption v-for="option in property.options" :key="String(option.value)" :value="option.value"
                        :label="option.label" />
                </ElSelect>
                <ElSwitch v-else-if="property.kind === 'boolean'" :aria-label="property.label"
                    :model-value="Boolean(node!.config?.[property.key] ?? property.default)" :disabled="!editing"
                    @update:model-value="
                        (value: string | number | boolean) => emit('setProperty', property, value === true)
                    " />
                <IdentifierInput v-else-if="property.optionSource && property.optionSource !== 'screens'" :kind="property.optionSource"
                    :source="String(node!.config?.source ?? 'product')" :node-id="node!.id" :label="property.label"
                    :model-value="String(node!.config?.[property.key] ?? property.default ?? '')" :disabled="!editing"
                    @change="emit('setProperty', property, $event)" />
                <PanelInput v-else :type="property.kind === 'number' ? 'number' : 'text'"
                    :aria-label="property.label"
                    :model-value="String(node!.config?.[property.key] ?? property.default ?? '')"
                    :disabled="!editing"
                    @change="(value: string) => emit('setProperty', property, value)" />
            </label>
            <component :is="component" v-for="(component, index) in inspectorComponents" :key="index" :node="node"
                :editing="editing" :update="(value: Partial<DrawingNode>) => emit('update', value)" />
            <!-- 单文件 Vue 与多文件源码包都能解析 defineProps：判据两处都写就必有一处漏（历史上只认 sourcePackage）。 -->
            <SourceComponentPropsEditor v-if="node && (definition?.html?.sourcePackage || definition?.html?.vueSource)"
                :node="node" :definition="definition" :editing="editing" @update="emit('update', $event)" />
            <div v-if="isNode && definition" class="port-summary">
                <span>{{ t('ports') }}</span><b>{{definition.ports.map((port) => port.id).join(' · ')}}</b>
            </div>
            <ElButton v-if="isNode" class="export-symbol" :disabled="!editing" @click="emit('exportSymbol')">
                {{ t('exportSymbol') }}
            </ElButton>
        </div>

        <div v-else-if="tab === 'decoration'" class="inspector-body">
            <label class="inspector-toggle">
                <ElSwitch size="small" :aria-label="t('shapes.hiddenObject')" :model-value="hidden"
                    :disabled="!editing"
                    @update:model-value="(value: string | number | boolean) => patch({ hidden: value === true })" />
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
            <EventBindingsEditor :node="current!" :editing="editing" :update="patch" :api-assets="apiAssets"
                :screens="screens" :flows="flows" :scripts="scripts" />
            <ShapeInputSection v-if="hasShapeRuntime" :input="shape!.input" :bound="Boolean(shape!.binding)"
                :editing="editing" :t="t" @update="emit('updateShape', { input: $event })" />
        </div>

        <div v-else class="inspector-body">
            <ShapeAppearanceRules v-if="hasShapeRuntime" :rules="shape!.appearanceRules" :editing="editing" :t="t"
                @update="emit('updateShape', { appearanceRules: $event })" />
            <ShapeOutput v-if="hasShapeRuntime && shape!.kind === 'text' && shape!.binding" :output="shape!.output"
                :font-size="shape!.fontSize" :decimals="shape!.binding.decimals" :editing="editing" :t="t"
                @update="emit('updateShape', { output: $event })" />
            <slot name="binding" :node="current" :update="patch" :editing="editing" />
            <label v-for="property in properties.filter(p => p.key === 'modelStateKey')" :key="property.key" v-show="isNode">
                {{ property.label }}
                <PanelInput :disabled="!editing" :aria-label="property.label" :model-value="String(node?.config?.[property.key] ?? '')"
                    @change="emit('setProperty', property, $event)" />
            </label>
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

/* JSON 属性用组件库的 textarea 承载：外观、聚焦与禁用都交给它，
   这里只补等宽字体与「不自动换行」的阅读需求（结构化文本按行对齐才好对照）。 */
.property-json :deep(.el-textarea__inner) {
    min-height: 120px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.5;
    white-space: pre;
    overflow-x: auto;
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

/* 铺满画布占满两列：按钮外观交给 el-button，这里只管网格位置。 */
.position-fields > .fill-canvas {
    grid-column: 1 / -1;
    margin-left: 0;
    width: 100%;
}

.color-row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

/* 色板触发器与文本输入同高：两者并排时高度不一致会显得错位。 */
.color-row > .el-color-picker {
    flex: 0 0 auto;
}

.color-row > .el-input {
    flex: 1 1 auto;
    min-width: 0;
}
</style>
