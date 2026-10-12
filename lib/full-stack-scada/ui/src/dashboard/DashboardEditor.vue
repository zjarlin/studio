<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { INDUSTRIAL_SYMBOLS, SYMBOL_CATEGORIES } from '../graphics/catalog.mjs'
import DashboardStage from './DashboardStage.vue'
import { dashboardMessages } from './messages'
import {
  CHART_KINDS,
  MAX_SOURCES,
  RANGES,
  applyDashboardCommands,
  createWidget,
  dashboardVariableIds
} from './dashboard.mjs'
import type { DashboardChartKind, DashboardDocument, DashboardRect, DashboardWidget } from './dashboard.mjs'

interface ScreenOption {
  id: string
  name: string
  legacy?: boolean
}

interface AssetOption {
  id: string
  code: string
  name: string
}

const props = withDefaults(
  defineProps<{
    dashboard: DashboardDocument
    screens?: ScreenOption[]
    variables?: AssetOption[]
    saving?: boolean
    dirty?: boolean
    error?: string
  }>(),
  { screens: () => [], variables: () => [], saving: false, dirty: false, error: '' }
)
const emit = defineEmits<{
  change: [dashboard: DashboardDocument]
  save: []
}>()

const { t } = useI18n({ useScope: 'local', messages: dashboardMessages })
defineSlots<{
  /** 宿主注入设备点位选择；组件只负责把绑定写回文档。 */
  binding(props: { widget: DashboardWidget; update: (patch: Partial<DashboardWidget>) => void }): unknown
}>()

const tab = ref<'components' | 'layers' | 'data'>('components')
const symbolCategory = ref('all')
const symbolQuery = ref('')
const selectedId = ref('')
const localError = ref('')

const selected = computed(() => props.dashboard.widgets.find((widget) => widget.id === selectedId.value))
const activeId = computed(() => selected.value?.id ?? '')
const symbols = computed(() => {
  const query = symbolQuery.value.trim().toLowerCase()
  return INDUSTRIAL_SYMBOLS.filter(
    (entry) =>
      (symbolCategory.value === 'all' || entry.category === symbolCategory.value) &&
      (!query || `${t('symbols.' + entry.code)} ${entry.code}`.toLowerCase().includes(query))
  )
})

function symbolLabel(code: string) {
  const label = t('symbols.' + code)
  return label === `symbols.${code}` ? code : label
}

function categoryLabel(category: string) {
  const label = t('categories.' + category)
  return label === `categories.${category}` ? category : label
}

const TYPE_LABELS: Record<string, string> = {
  SYMBOL: 'symbol',
  SCREEN_REF: 'screenRef',
  CHART: 'chart',
  METRIC: 'metric',
  TEXT: 'text',
  CLOCK: 'clock'
}

const RANGE_LABELS: Record<string, string> = {
  'last-15m': 'range15m',
  'last-1h': 'range1h',
  'last-8h': 'range8h',
  'last-24h': 'range24h'
}

function typeLabel(type: string) {
  return t(TYPE_LABELS[type] ?? 'widget')
}

function rangeLabel(range?: string) {
  return t(RANGE_LABELS[range ?? 'last-1h'] ?? 'range1h')
}

/** 拖拽与输入都可能越界；这里先收敛，再交给共享指令做最终校验。 */
function clampRect(rect: DashboardRect): DashboardRect {
  const clamp = (value: number) => Math.min(8192, Math.max(-8192, Math.round(value)))
  return [clamp(rect[0]), clamp(rect[1]), Math.min(8192, Math.max(24, clamp(rect[2]))), Math.min(8192, Math.max(24, clamp(rect[3])))]
}

/** 所有结构变更都经过共享指令，失败保留原文档并提示原因。 */
function run(commands: Parameters<typeof applyDashboardCommands>[1]) {
  try {
    const next = applyDashboardCommands(props.dashboard, commands)
    localError.value = ''
    emit('change', next)
    return next
  } catch (cause) {
    localError.value = cause instanceof Error ? cause.message : String(cause)
    return props.dashboard
  }
}

function addWidget(widget: Partial<DashboardWidget>) {
  const next = run([{ op: 'add', widget }])
  const created = next.widgets[next.widgets.length - 1]
  if (created) selectedId.value = created.id
  tab.value = 'components'
}

function addSymbol(code: string) {
  addWidget({ ...createWidget('SYMBOL', { symbol: code, rect: [48, 48, 200, 200], label: symbolLabel(code) }) })
}

function addScreen(viewId: string) {
  const screen = props.screens.find((item) => item.id === viewId)
  addWidget(createWidget('SCREEN_REF', { viewId, rect: [48, 48, 900, 420], label: screen?.name ?? '' }))
}

function addChart(chart: DashboardChartKind) {
  addWidget(createWidget('CHART', { chart, rect: [48, 48, 600, 300], sources: [] }))
}

function addBasic(type: 'METRIC' | 'TEXT' | 'CLOCK') {
  addWidget(createWidget(type, { rect: type === 'METRIC' ? [48, 48, 260, 130] : [48, 48, 360, 60] }))
}

function updateWidget(id: string, patch: Partial<DashboardWidget>) {
  run([{ op: 'update', id, patch }])
}

function selectWidget(id: string) {
  selectedId.value = id
}

function applyRect(payload: { id: string; rect: DashboardRect }) {
  updateRect(payload.id, payload.rect)
}

function updateRect(id: string, rect: DashboardRect) {
  run([{ op: 'rect', id, rect: clampRect(rect) }])
}

function nudge(id: string, axis: 0 | 1 | 2 | 3, delta: number) {
  const widget = props.dashboard.widgets.find((item) => item.id === id)
  if (!widget) return
  const rect: DashboardRect = [...widget.rect]
  rect[axis] = Math.round(rect[axis] + delta)
  if (axis >= 2 && rect[axis] < 24) rect[axis] = 24
  updateRect(id, rect)
}

function removeWidget(id: string) {
  run([{ op: 'remove', id }])
  if (selectedId.value === id) selectedId.value = ''
}

function duplicate(id: string) {
  const widget = props.dashboard.widgets.find((item) => item.id === id)
  if (!widget) return
  const copy: Partial<DashboardWidget> = structuredClone(widget)
  delete copy.id
  copy.rect = [widget.rect[0] + 24, widget.rect[1] + 24, widget.rect[2], widget.rect[3]]
  addWidget(copy)
}

function order(id: string, action: 'front' | 'back' | 'forward' | 'backward') {
  run([{ op: 'order', id, action }])
}

function addSource(id: string, variableId: string) {
  const widget = props.dashboard.widgets.find((item) => item.id === id)
  if (!widget || (widget.sources?.length ?? 0) >= MAX_SOURCES) return
  updateWidget(id, { sources: [...(widget.sources ?? []), { variableId, label: '' }] })
}

function removeSource(id: string, index: number) {
  const widget = props.dashboard.widgets.find((item) => item.id === id)
  if (!widget) return
  updateWidget(id, { sources: (widget.sources ?? []).filter((_, position) => position !== index) })
}

function updateSource(id: string, index: number, variableId: string) {
  const widget = props.dashboard.widgets.find((item) => item.id === id)
  if (!widget) return
  updateWidget(id, {
    sources: (widget.sources ?? []).map((source, position) => (position === index ? { ...source, variableId } : source))
  })
}

function setCanvas(patch: Partial<DashboardDocument['canvas']>) {
  run([{ op: 'canvas', patch }])
}

function bindVariable(id: string, variableId: string) {
  if (!variableId) {
    updateWidget(id, { binding: undefined })
    return
  }
  updateWidget(id, { binding: { variableId, unit: '', decimals: 1, maxAgeMillis: 30000, runningValue: '', alarmValue: '' } })
}

function variableOf(widget: DashboardWidget) {
  return props.variables.find((item) => item.id === widget.binding?.variableId)
}

defineExpose({ selectedId, select: (id: string) => (selectedId.value = id) })
</script>

<template>
  <section class="dashboard-editor" :aria-busy="saving">
    <aside class="dashboard-palette">
      <div class="palette-tabs">
        <button type="button" :class="{ 'is-active': tab === 'components' }" @click="tab = 'components'">
          {{ t('components') }}
        </button>
        <button type="button" :class="{ 'is-active': tab === 'layers' }" @click="tab = 'layers'">
          {{ t('layers') }}
        </button>
        <button type="button" :class="{ 'is-active': tab === 'data' }" @click="tab = 'data'">
          {{ t('data') }}
        </button>
      </div>

      <div v-if="tab === 'components'" class="palette-body">
        <section>
          <h4>{{ t('groupSymbols') }}</h4>
          <input v-model="symbolQuery" class="palette-search" type="search" :placeholder="t('groupSymbols')" />
          <div class="palette-chips">
            <button type="button" :class="{ 'is-active': symbolCategory === 'all' }" @click="symbolCategory = 'all'">
              {{ t('filterAll') }}
            </button>
            <button
              v-for="category in SYMBOL_CATEGORIES"
              :key="category"
              type="button"
              :class="{ 'is-active': symbolCategory === category }"
              @click="symbolCategory = category"
            >
              {{ categoryLabel(category) }}
            </button>
          </div>
          <div class="symbol-grid">
            <button v-for="entry in symbols" :key="entry.code" type="button" :title="symbolLabel(entry.code)" @click="addSymbol(entry.code)">
              {{ symbolLabel(entry.code) }}
            </button>
          </div>
        </section>

        <section>
          <h4>{{ t('groupScreens') }}</h4>
          <p v-if="!screens.length" class="palette-empty">{{ t('noScreens') }}</p>
          <div v-else class="palette-list">
            <button v-for="screen in screens" :key="screen.id" type="button" @click="addScreen(screen.id)">
              {{ screen.name }}<em v-if="screen.legacy">{{ t('legacyScreen') }}</em>
            </button>
          </div>
        </section>

        <section>
          <h4>{{ t('groupCharts') }}</h4>
          <div class="palette-chips">
            <button type="button" @click="addChart('LINE')">{{ t('chartLine') }}</button>
            <button type="button" @click="addChart('BAR')">{{ t('chartBar') }}</button>
            <button type="button" @click="addChart('PIE')">{{ t('chartPie') }}</button>
            <button type="button" @click="addChart('GAUGE')">{{ t('chartGauge') }}</button>
            <button type="button" @click="addChart('RADAR')">{{ t('chartRadar') }}</button>
          </div>
        </section>

        <section>
          <h4>{{ t('groupBasics') }}</h4>
          <div class="palette-chips">
            <button type="button" @click="addBasic('METRIC')">{{ t('metric') }}</button>
            <button type="button" @click="addBasic('TEXT')">{{ t('text') }}</button>
            <button type="button" @click="addBasic('CLOCK')">{{ t('clock') }}</button>
          </div>
        </section>
      </div>

      <div v-else-if="tab === 'layers'" class="palette-body">
        <div class="palette-list">
          <button
            v-for="widget in [...dashboard.widgets].reverse()"
            :key="widget.id"
            type="button"
            :class="{ 'is-active': widget.id === selectedId }"
            @click="selectedId = widget.id"
          >
            {{ widget.label || typeLabel(widget.type) }}
          </button>
        </div>
        <p v-if="!dashboard.widgets.length" class="palette-empty">{{ t('selectWidget') }}</p>
      </div>

      <div v-else class="palette-body">
        <section>
          <h4>{{ t('data') }}</h4>
          <ul class="palette-data">
            <li>{{ t('bindingVariable') }}<em>{{ variables.length }}</em></li>
            <li>{{ t('dashboards') }}<em>{{ dashboardVariableIds(dashboard).length }}</em></li>
            <li>{{ t('groupScreens') }}<em>{{ screens.length }}</em></li>
          </ul>
          <p class="palette-empty">{{ t('unboundHint') }}</p>
        </section>
      </div>
    </aside>

    <div class="dashboard-surface">
      <header class="surface-bar">
        <span>{{ dashboard.title || t('title') }}</span>
        <span v-if="dirty" class="surface-dirty">{{ t('unsaved') }}</span>
        <span v-if="saving" class="surface-dirty">{{ t('saving') }}</span>
        <span class="surface-spacer"></span>
        <label class="surface-grid">
          {{ t('grid') }}
          <input
            type="number"
            min="1"
            max="64"
            :value="dashboard.canvas.grid"
            @change="setCanvas({ grid: Number(($event.target as HTMLInputElement).value) || 8 })"
          />
        </label>
        <span class="surface-size">{{ t('canvasSize') }} {{ dashboard.canvas.width }} × {{ dashboard.canvas.height }}</span>
      </header>
      <DashboardStage
        :dashboard="dashboard"
        :mode="'edit'"
        :selected-id="selectedId"
        :editing="true"
        @select="selectWidget"
        @rect="applyRect"
      />
      <p v-if="localError || error" class="surface-error" role="alert">{{ localError || error }}</p>
    </div>

    <aside class="dashboard-properties">
      <h4>{{ t('properties') }}</h4>
      <p v-if="!selected" class="palette-empty">{{ t('selectWidget') }}</p>
      <template v-else>
        <div class="property-row">
          <label>{{ t('widget') }}</label>
          <span>{{ typeLabel(selected.type) }}</span>
        </div>
        <div class="property-field">
          <label :for="`dash-label-${selected.id}`">{{ t('label') }}</label>
          <input
            :id="`dash-label-${selected.id}`"
            type="text"
            :value="selected.label ?? ''"
            @change="updateWidget(selected.id, { label: ($event.target as HTMLInputElement).value })"
          />
        </div>

        <template v-if="selected.type === 'TEXT'">
          <div class="property-field">
            <label :for="`dash-text-${selected.id}`">{{ t('content') }}</label>
            <textarea
              :id="`dash-text-${selected.id}`"
              :value="selected.text ?? ''"
              @change="updateWidget(selected.id, { text: ($event.target as HTMLTextAreaElement).value })"
            ></textarea>
          </div>
          <div class="property-field">
            <label :for="`dash-size-${selected.id}`">{{ t('fontSize') }}</label>
            <input
              :id="`dash-size-${selected.id}`"
              type="number"
              min="10"
              max="200"
              :value="selected.size ?? 16"
              @change="updateWidget(selected.id, { size: Number(($event.target as HTMLInputElement).value) || 16 })"
            />
          </div>
          <div class="property-field">
            <label>{{ t('align') }}</label>
            <select :value="selected.align ?? 'left'" @change="updateWidget(selected.id, { align: ($event.target as HTMLSelectElement).value as 'left' })">
              <option value="left">{{ t('alignLeft') }}</option>
              <option value="center">{{ t('alignCenter') }}</option>
              <option value="right">{{ t('alignRight') }}</option>
            </select>
          </div>
        </template>

        <template v-if="selected.type === 'CHART'">
          <div class="property-field">
            <label>{{ t('chart') }}</label>
            <select :value="selected.chart" @change="updateWidget(selected.id, { chart: ($event.target as HTMLSelectElement).value as DashboardChartKind })">
              <option v-for="kind in CHART_KINDS" :key="kind" :value="kind">{{ kind }}</option>
            </select>
          </div>
          <div class="property-field">
            <label>{{ t('range') }}</label>
            <select :value="selected.range" @change="updateWidget(selected.id, { range: ($event.target as HTMLSelectElement).value as 'last-1h' })">
              <option v-for="range in RANGES" :key="range" :value="range">{{ rangeLabel(range) }}</option>
            </select>
          </div>
        </template>

        <div class="property-field">
          <label>{{ t('position') }}</label>
          <div class="property-quad">
            <input type="number" :value="selected.rect[0]" @change="updateRect(selected.id, [Number(($event.target as HTMLInputElement).value) || 0, selected.rect[1], selected.rect[2], selected.rect[3]])" />
            <input type="number" :value="selected.rect[1]" @change="updateRect(selected.id, [selected.rect[0], Number(($event.target as HTMLInputElement).value) || 0, selected.rect[2], selected.rect[3]])" />
          </div>
        </div>
        <div class="property-field">
          <label>{{ t('size') }}</label>
          <div class="property-quad">
            <input type="number" min="24" :value="selected.rect[2]" @change="nudge(selected.id, 2, Number(($event.target as HTMLInputElement).value) - selected.rect[2])" />
            <input type="number" min="24" :value="selected.rect[3]" @change="nudge(selected.id, 3, Number(($event.target as HTMLInputElement).value) - selected.rect[3])" />
          </div>
        </div>

        <div class="property-actions">
          <button type="button" @click="order(selected.id, 'forward')">{{ t('moveUp') }}</button>
          <button type="button" @click="order(selected.id, 'backward')">{{ t('moveDown') }}</button>
          <button type="button" @click="order(selected.id, 'front')">{{ t('bringFront') }}</button>
          <button type="button" @click="order(selected.id, 'back')">{{ t('sendBack') }}</button>
          <button type="button" @click="duplicate(selected.id)">{{ t('duplicate') }}</button>
          <button type="button" class="is-danger" @click="removeWidget(selected.id)">{{ t('deleteWidget') }}</button>
        </div>

        <h4>{{ t('data') }}</h4>
        <div class="property-field">
          <label :for="`dash-var-${selected.id}`">{{ t('bindingVariable') }}</label>
          <select
            :id="`dash-var-${selected.id}`"
            :value="selected.binding?.variableId ?? ''"
            @change="bindVariable(selected.id, ($event.target as HTMLSelectElement).value)"
          >
            <option value="">{{ t('bindingNone') }}</option>
            <option v-for="variable in variables" :key="variable.id" :value="variable.id">
              {{ variable.name }} ({{ variable.code }})
            </option>
          </select>
          <p v-if="variableOf(selected)" class="property-hint">{{ t('bindingVariable') }} · {{ variableOf(selected)?.code }}</p>
        </div>

        <div class="property-field">
          <label>{{ t('unit') }} / {{ t('decimals') }}</label>
          <div class="property-quad">
            <input
              type="text"
              maxlength="16"
              :value="selected.binding?.unit ?? ''"
              @change="updateWidget(selected.id, { binding: { ...(selected.binding ?? { unit: '', decimals: 1, maxAgeMillis: 30000, runningValue: '', alarmValue: '' }), unit: ($event.target as HTMLInputElement).value } })"
            />
            <input
              type="number"
              min="0"
              max="6"
              :value="selected.binding?.decimals ?? 1"
              @change="updateWidget(selected.id, { binding: { ...(selected.binding ?? { unit: '', maxAgeMillis: 30000, runningValue: '', alarmValue: '' }), decimals: Number(($event.target as HTMLInputElement).value) || 0 } })"
            />
          </div>
        </div>

        <slot name="binding" :widget="selected" :update="(patch: Partial<DashboardWidget>) => updateWidget(activeId, patch)" />

        <template v-if="selected.type === 'CHART'">
          <div class="property-field">
            <label>{{ t('sources') }}</label>
            <div v-for="(source, index) in selected.sources ?? []" :key="index" class="property-source">
              <select :value="source.variableId" @change="updateSource(activeId, index, ($event.target as HTMLSelectElement).value)">
                <option v-for="variable in variables" :key="variable.id" :value="variable.id">
                  {{ variable.name }} ({{ variable.code }})
                </option>
              </select>
              <button type="button" @click="removeSource(activeId, index)">{{ t('removeSource') }}</button>
            </div>
            <select
              v-if="(selected.sources?.length ?? 0) < MAX_SOURCES"
              value=""
              @change="addSource(activeId, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">{{ t('addSource') }}</option>
              <option v-for="variable in variables" :key="variable.id" :value="variable.id">
                {{ variable.name }} ({{ variable.code }})
              </option>
            </select>
          </div>
        </template>
      </template>
    </aside>
  </section>
</template>

<style scoped>
.dashboard-editor {
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr) 300px;
  gap: 12px;
  align-items: start;
}

.dashboard-palette,
.dashboard-properties {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  max-height: 78vh;
  overflow: auto;
}

.palette-tabs {
  display: flex;
  gap: 4px;
}

.palette-tabs button,
.palette-chips button,
.palette-list button,
.symbol-grid button,
.property-actions button {
  cursor: pointer;
  border-radius: 8px;
  border: 1px solid var(--el-border-color);
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-primary);
  font: inherit;
  font-size: 12px;
  padding: 5px 9px;
}

.palette-tabs button {
  flex: 1;
}

.palette-tabs button.is-active,
.palette-chips button.is-active,
.palette-list button.is-active {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.palette-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.dashboard-palette h4,
.dashboard-properties h4 {
  margin: 0 0 8px;
  font-size: 12px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--el-text-color-secondary);
}

.palette-search {
  width: 100%;
  margin-bottom: 8px;
  padding: 5px 9px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color);
  font: inherit;
  font-size: 12px;
}

.palette-chips,
.palette-list,
.symbol-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.symbol-grid button {
  flex: 0 0 calc(50% - 3px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.palette-list {
  flex-direction: column;
}

.palette-list button {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  text-align: left;
}

.palette-list em,
.palette-data em {
  font-style: normal;
  color: var(--el-text-color-secondary);
}

.palette-data {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}

.palette-data li {
  display: flex;
  justify-content: space-between;
  color: var(--el-text-color-secondary);
}

.palette-empty {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.dashboard-surface {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.surface-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.surface-spacer {
  flex: 1;
}

.surface-dirty {
  color: var(--el-color-warning);
}

.surface-grid {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.surface-grid input {
  width: 56px;
  padding: 3px 6px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  font: inherit;
}

.surface-error {
  margin: 0;
  font-size: 12px;
  color: var(--el-color-danger);
}

.dashboard-properties {
  gap: 8px;
}

.property-row,
.property-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.property-row {
  flex-direction: row;
  justify-content: space-between;
}

.property-field label {
  color: var(--el-text-color-secondary);
}

.property-field input,
.property-field select,
.property-field textarea {
  width: 100%;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color);
  font: inherit;
  font-size: 12px;
}

.property-field textarea {
  min-height: 60px;
  resize: vertical;
}

.property-quad {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.property-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.property-actions button.is-danger {
  border-color: var(--el-color-danger-light-5);
  color: var(--el-color-danger);
}

.property-source {
  display: flex;
  gap: 6px;
  align-items: center;
}

.property-source button {
  flex: none;
}

.property-hint {
  margin: 0;
  color: var(--el-text-color-secondary);
}

@media (max-width: 1100px) {
  .dashboard-editor {
    grid-template-columns: minmax(0, 1fr);
  }

  .dashboard-palette,
  .dashboard-properties {
    max-height: none;
  }
}
</style>
