<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PropertyContribution } from '../../../../common/canvas-kernel/src/plugin/types.d.mts'
import type { SymbolDefinition, SymbolState } from './catalog.mjs'
import { SYMBOL_STATES } from './catalog.mjs'
import type { DrawingNode, DrawingShape } from './scene.mjs'
import type { DrawingDecoration } from './decoration.d.mts'
import SymbolPreview from './SymbolPreview.vue'
import PropertyListEditor from './PropertyListEditor.vue'
import DecorationEditor from './DecorationEditor.vue'
import MotionBar from './MotionBar.vue'
import ShapeProperties from './ShapeProperties.vue'
import ShapeAppearanceRules from './ShapeAppearanceRules.vue'
import ShapeOutput from './ShapeOutput.vue'
import ShapeInputSection from './ShapeInputSection.vue'
import VisibilityConditionEditor from './VisibilityConditionEditor.vue'
import EventBindingsEditor from './EventBindingsEditor.vue'
import { graphicsMessages } from './messages'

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
  update: [patch: Partial<DrawingNode>, coalesceKey?: string]
  updateShape: [patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>]
  decoration: [decoration: DrawingDecoration | undefined]
  setListProperty: [property: PropertyContribution, value: unknown[]]
  setProperty: [property: PropertyContribution, event: Event]
  exportSymbol: []
}>()

const { t } = useI18n({ useScope: 'local', messages: graphicsMessages })

const TABS = ['basic', 'decoration', 'motion', 'interaction', 'data'] as const
type Tab = (typeof TABS)[number]
const isNode = computed(() => Boolean(props.node))
const current = computed(() => props.node ?? props.shape)
const decoration = computed(() => current.value?.decoration)
const hidden = computed(() => current.value?.hidden === true)
// 形状的属性变化/输出/输入只在形状上出现，符号图元没有这些字段。
const hasShapeRuntime = computed(() => Boolean(props.shape))
const tab = ref<Tab>((props.initialTab as Tab) || 'basic')
// 工具条上的「属性」按动作指定页签：面板已展开时也要切过去，不能只在首次挂载生效。
watch(
  () => props.initialTab,
  (next) => {
    if (next && TABS.includes(next as Tab)) tab.value = next as Tab
  }
)

/** 两种对象共用的字段用同一入口写回，避免上层再判断一次类型。 */
function patch(values: Record<string, unknown>, coalesceKey?: string) {
  if (props.shape) {
    emit('updateShape', values as Partial<Omit<DrawingShape, 'id' | 'kind'>>)
    return
  }
  emit('update', values as Partial<DrawingNode>, coalesceKey)
}

function setDecoration(next: DrawingDecoration | undefined) {
  emit('decoration', next)
}
</script>

<template>
  <div class="selection-inspector">
    <div v-if="isNode && definition" class="selected-preview">
      <SymbolPreview :code="node!.symbol" :state="node!.state" :catalog="[definition]" />
    </div>
    <p class="selected-kind">
      {{ isNode ? symbolLabel(node!.symbol) : t('shapes.' + shape!.kind) }}
    </p>
    <nav class="inspector-tabs" role="tablist" aria-label="t('properties')">
      <button
        v-for="name in TABS"
        :key="name"
        type="button"
        role="tab"
        :aria-selected="tab === name"
        :class="{ active: tab === name }"
        @click="tab = name"
      >
        {{ t('tabs.' + name) }}
      </button>
    </nav>

    <div v-if="tab === 'basic'" class="inspector-body">
      <label v-if="isNode">
        {{ t('name') }}
        <input
          :value="node!.label"
          :disabled="!editing"
          maxlength="100"
          @focus="($event.target as HTMLInputElement).select()"
          @input="patch({ label: ($event.target as HTMLInputElement).value }, 'label:' + node!.id)"
        />
      </label>
      <blockquote v-else>
        <ShapeProperties :shape="shape!" :editing="editing" :t="t" @update="emit('updateShape', $event)" />
      </blockquote>
      <div v-if="isNode" class="position-fields">
        <label>X<input type="number" :value="node!.x" :disabled="!editing" @change="patch({ x: Number(($event.target as HTMLInputElement).value) })" /></label>
        <label>Y<input type="number" :value="node!.y" :disabled="!editing" @change="patch({ y: Number(($event.target as HTMLInputElement).value) })" /></label>
      </div>
      <div v-if="isNode" class="position-fields">
        <label>{{ t('scale') }}<input type="number" min="0.25" max="8" step="0.1" :value="node!.scale" :disabled="!editing" @change="patch({ scale: Number(($event.target as HTMLInputElement).value) })" /></label>
        <label>{{ t('rotation') }}<input type="number" min="-360" max="360" step="15" :value="node!.rotation" :disabled="!editing" @change="patch({ rotation: Number(($event.target as HTMLInputElement).value) })" /></label>
      </div>
      <label v-if="isNode">
        {{ t('state') }}
        <select
          :value="node!.state"
          :disabled="!editing"
          @change="patch({ state: ($event.target as HTMLSelectElement).value as SymbolState })"
        >
          <option v-for="state in SYMBOL_STATES" :key="state" :value="state" :selected="state === node!.state">
            {{ t('states.' + state) }}
          </option>
        </select>
      </label>
      <label v-for="property in isNode ? properties : []" :key="property.key" class="property-item">
        {{ property.label }}
        <PropertyListEditor
          v-if="property.kind === 'list'"
          :property="property"
          :value="(node!.config?.[property.key] ?? property.default) as unknown[]"
          :disabled="!editing"
          @change="emit('setListProperty', property, $event)"
        />
        <select
          v-else-if="property.kind === 'select'"
          :value="node!.config?.[property.key] ?? property.default"
          :disabled="!editing"
          @change="emit('setProperty', property, $event)"
        >
          <option
            v-for="option in property.options"
            :key="String(option.value)"
            :value="option.value"
            :selected="String(option.value) === String(node!.config?.[property.key] ?? property.default)"
          >
            {{ option.label }}
          </option>
        </select>
        <input
          v-else
          :type="property.kind === 'boolean' ? 'checkbox' : property.kind === 'binding' || property.kind === 'id' ? 'text' : property.kind"
          :value="node!.config?.[property.key] ?? property.default"
          :checked="Boolean(node!.config?.[property.key] ?? property.default)"
          :disabled="!editing"
          @change="emit('setProperty', property, $event)"
        />
      </label>
      <component
        :is="component"
        v-for="(component, index) in inspectorComponents"
        :key="index"
        :node="node"
        :editing="editing"
        :update="(value: Partial<DrawingNode>) => emit('update', value)"
      />
      <div v-if="isNode && definition" class="port-summary">
        <span>{{ t('ports') }}</span><b>{{ definition.ports.map((port) => port.id).join(' · ') }}</b>
      </div>
      <button v-if="isNode" type="button" class="export-symbol" @click="emit('exportSymbol')">
        {{ t('exportSymbol') }}
      </button>
    </div>

    <div v-else-if="tab === 'decoration'" class="inspector-body">
      <label class="inspector-toggle">
        <input type="checkbox" :checked="hidden" :disabled="!editing" @change="patch({ hidden: ($event.target as HTMLInputElement).checked })" />
        {{ t('shapes.hiddenObject') }}
      </label>
      <p class="inspector-hint">{{ t('shapes.hiddenHint') }}</p>
      <DecorationEditor :decoration="decoration" :editing="editing" @update="setDecoration" />
    </div>

    <div v-else-if="tab === 'motion'" class="inspector-body">
      <MotionBar
        :animations="current?.animations"
        :origin="current?.animationOrigin"
        :binding="current?.binding"
        :editing="editing"
        @update="patch($event)"
      />
    </div>

    <div v-else-if="tab === 'interaction'" class="inspector-body">
      <VisibilityConditionEditor :node="current!" :editing="editing" :update="patch" />
      <EventBindingsEditor :node="current!" :editing="editing" :update="patch" :api-assets="apiAssets" />
      <ShapeInputSection
        v-if="hasShapeRuntime"
        :input="shape!.input"
        :bound="Boolean(shape!.binding)"
        :editing="editing"
        :t="t"
        @update="emit('updateShape', { input: $event })"
      />
      <slot name="binding" :node="current" :update="patch" :editing="editing" />
    </div>

    <div v-else class="inspector-body">
      <ShapeAppearanceRules
        v-if="hasShapeRuntime"
        :rules="shape!.appearanceRules"
        :editing="editing"
        :t="t"
        @update="emit('updateShape', { appearanceRules: $event })"
      />
      <ShapeOutput
        v-if="hasShapeRuntime && shape!.kind === 'text' && shape!.binding"
        :output="shape!.output"
        :font-size="shape!.fontSize"
        :decimals="shape!.binding.decimals"
        :editing="editing"
        :t="t"
        @update="emit('updateShape', { output: $event })"
      />
      <p v-if="!hasShapeRuntime" class="inspector-hint">{{ t('shapes.decorationHint') }}</p>
    </div>
  </div>
</template>

<style scoped>
.selection-inspector {
  display: grid;
  gap: 8px;
}
.selected-preview {
  display: flex;
  justify-content: center;
  padding: 6px 0;
}
.selected-kind {
  margin: 0;
  color: var(--scada-text-strong);
  font-size: 12px;
  font-weight: 600;
}
/* 页签固定在面板顶部，内容在其下方滚动：属性再多也不会把页签挤到看不见的位置。 */
.inspector-tabs {
  display: flex;
  gap: 2px;
  overflow-x: auto;
  border-bottom: 1px solid var(--scada-track);
  scrollbar-width: thin;
}
.inspector-tabs button {
  flex: 0 0 auto;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: 5px 5px 0 0;
  background: transparent;
  color: var(--scada-text-muted);
  font-size: 12px;
}
.inspector-tabs button.active {
  border-color: var(--scada-track);
  background: var(--scada-bg-panel);
  color: var(--scada-text-accent);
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
  align-items: center;
  gap: 6px;
}
.inspector-hint {
  margin: 0;
  color: var(--scada-text-dim);
  font-size: 12px;
}
</style>
