<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import request from '../../host/request'
import { useRoute } from 'vue-router'
import { useControlLogicAssets } from '../../workspace/useControlLogicAssets'
import { controlBlockRegistry, validateControlDocument } from '../../../../../../lib/biz/scada/src/main/resources/scada-runtime/control-assets.mjs'
import { Refresh, VideoPlay } from '@element-plus/icons-vue'
import { useI18n } from '../../host/i18n'
import {
  advanceSfc,
  evaluateFbd,
  fbdOrder,
  FBD_CATEGORIES,
  SFC_BRANCH_TYPES,
  SFC_STEP_TYPES,
  validateFbd,
  validateSfc
} from './control-logic.mjs'

const { t } = useI18n()

interface FbdBlock {
  id: string
  type: string
  inputs: Record<string, string>
}

interface SfcStep {
  id: string
  name?: string
  type?: 'INITIAL' | 'NORMAL'
  timeoutMillis?: number
  actions?: Record<string, unknown>[]
}

interface SfcTransition {
  id: string
  from: string
  to?: string | null
  condition: string
  branchId?: string
  branchType?: 'SELECT' | 'PARALLEL'
  priority?: number
}

// 变量表：控制逻辑的输入来源。键不加 '#'，图中用 '#键' 引用。
interface ControlTag { key: string; value: string; variableId?: string | null }
const fbdTags = ref<ControlTag[]>([
  { key: 'run', value: 'true' },
  { key: 'level', value: '80' }
])

// 默认功能块图：运行许可 + 液位超限 → 报警输出。与实时点位的绑定由编辑器负责。
const blocks = ref<FbdBlock[]>([
  { id: 'run', type: 'AND', inputs: { a: '#run', b: '=TRUE' } },
  { id: 'high', type: 'GT', inputs: { a: '#level', b: '=60' } },
  { id: 'alarm', type: 'AND', inputs: { a: 'run.Q', b: 'high.Q' } }
])

// 默认顺序功能图：待机 → 启动 → 运行，任一时刻可跳回待机。
const steps = ref<SfcStep[]>([
  { id: 's0', name: '待机', type: SFC_STEP_TYPES.INITIAL },
  { id: 's1', name: '启动', type: SFC_STEP_TYPES.NORMAL, timeoutMillis: 30000 },
  { id: 's2', name: '运行', type: SFC_STEP_TYPES.NORMAL }
])
const transitions = ref<SfcTransition[]>([
  { id: 't0', from: 's0', to: 's1', condition: '#run' },
  { id: 't1', from: 's1', to: 's2', condition: '#ready' },
  { id: 't2', from: 's2', to: 's0', condition: '#stop' }
])

const map = ref<'fbd' | 'sfc'>('fbd')
const sfcTags = ref<ControlTag[]>([{ key: 'run', value: 'true' }, { key: 'ready', value: 'false' }, { key: 'stop', value: 'false' }])
const tags = computed(() => map.value === 'fbd' ? fbdTags.value : sfcTags.value)
const singleStep = ref(false)
const result = ref<Record<string, unknown> | null>(null)
const chartState = ref<ReturnType<typeof advanceSfc> | null>(null)
const error = ref('')

// 自定义功能块的名称与引脚，运行时注册一次。
const custom = ref({ name: 'CLAMP', inputs: 'in,low,high', outputs: 'Q' })
const customBlocks = ref<{ name: string; inputs: string[]; outputs: string[]; algorithm: string }[]>([])
const registry = computed(() => controlBlockRegistry(customBlocks.value))
const route = useRoute()
const projectId = computed(() => typeof route.query.project === 'string' ? route.query.project : '')
const document = computed(() => ({
  version: 1,
  fbd: { tags: fbdTags.value, blocks: blocks.value },
  sfc: { tags: sfcTags.value, steps: steps.value, transitions: transitions.value },
  customBlocks: customBlocks.value
}))
const initialDocument: typeof document.value = JSON.parse(JSON.stringify(document.value))
function applyDocument(content: Record<string, unknown>) {
  validateControlDocument(content)
  const saved = content as typeof initialDocument
  fbdTags.value = saved.fbd.tags
  sfcTags.value = saved.sfc.tags
  blocks.value = saved.fbd.blocks
  steps.value = saved.sfc.steps
  transitions.value = saved.sfc.transitions
  customBlocks.value = saved.customBlocks ?? []
  reset()
}
let runGeneration = 0
const trialSource = ref<'local' | 'project' | null>(null)
const running = ref(false)
const inputReadings = ref<{ id: string; code: string; value: unknown; quality: string; sampledAt: number | null }[]>([])
const persistence = useControlLogicAssets(projectId, document, applyDocument, initialDocument)
watch(document, reset, { deep: true })
const { assets, variables, selectedId, selected, code, name, busy, error: persistenceError, dirty,
  create, select, save, archive, load, archived, recycleVisible, recyclePage, recycleTotal, loadArchived, restore } = persistence


const tagValues = computed(() =>
  Object.fromEntries(
    tags.value
      .filter((item) => item.key.trim())
      .map((item) => {
        const raw = item.value.trim()
        if (raw === 'true' || raw === 'false') return [item.key.trim(), raw === 'true']
        const number = Number(raw)
        return [item.key.trim(), Number.isFinite(number) && raw !== '' ? number : raw]
      })
  )
)

const fbdErrors = computed(() => validateFbd({ blocks: blocks.value }, registry.value))
const sfcErrors = computed(() =>
  validateSfc({ steps: steps.value, transitions: transitions.value })
)

const blockOptions = computed(() =>
  Object.entries(registry.value).map(([value, definition]) => ({
    value,
    label: `${value} · ${definition.label}`,
    category: definition.category
  }))
)

const blockInputs = (type: string): string[] => registry.value[type]?.inputs ?? []
const blockOutputs = (type: string): string[] => registry.value[type]?.outputs ?? []

// 引脚取值来源：外部变量、常量或已存在功能块的输出。
const sourceOptions = computed(() => [
  ...tags.value
    .filter((item) => item.key.trim())
    .map((item) => ({ value: `#${item.key.trim()}`, label: `#${item.key.trim()}` })),
  ...blocks.value.flatMap((item) =>
    blockOutputs(item.type).map((port) => ({
      value: `${item.id}.${port}`,
      label: `${item.id}.${port}`
    }))
  )
])

// 每个引脚可选的取值来源：已声明的变量、已有功能块的输出。常量直接手填 '=值'。
const functionBlocks = computed(() =>
  FBD_CATEGORIES.map((category) => ({
    label: category.label,
    options: blockOptions.value.filter((item) => item.category === category.value)
  }))
)

async function runProject() {
  if (running.value || busy.value || dirty.value || !selected.value) return
  if (trialSource.value !== 'project') chartState.value = null
  trialSource.value = 'project'
  const token = ++runGeneration
  running.value = true
  error.value = ''
  const project = projectId.value
  const id = selected.value.id
  const revision = selected.value.revision
  const mode = map.value
  const snapshot = JSON.stringify(document.value)
  try {
    const response = await request.post<{ result: { value: unknown; quality: string; message?: string; inputs: typeof inputReadings.value } }>({
      url: '/iot/scada-asset/control-preview', params: { projectId: project },
      data: { assetId: id, expectedRevision: revision, mode, state: mode === 'sfc' ? chartState.value : null, singleStep: singleStep.value }
    })
    if (token !== runGeneration || project !== projectId.value || id !== selectedId.value || revision !== selected.value?.revision || mode !== map.value || snapshot !== JSON.stringify(document.value)) return
    inputReadings.value = response.result.inputs
    if (response.result.quality !== 'GOOD') {
      result.value = null
      chartState.value = null
      error.value = `${response.result.quality}: ${response.result.message ?? t('scada.controlBadInput')}`
      return
    }
    if (mode === 'fbd') {
      result.value = response.result.value as typeof result.value
      chartState.value = null
    } else {
      chartState.value = response.result.value as typeof chartState.value
      result.value = null
    }
  } catch (cause) {
    if (token === runGeneration && project === projectId.value && id === selectedId.value) {
      result.value = null
      chartState.value = null
      error.value = String((cause as Error).message ?? cause)
    }
  } finally { running.value = false }
}

function run() {
  if (trialSource.value !== 'local') chartState.value = null
  trialSource.value = 'local'
  inputReadings.value = []
  error.value = ''
  try {
    if (map.value === 'fbd') {
      result.value = evaluateFbd({ blocks: blocks.value }, tagValues.value, { now: Date.now(), registry: registry.value })
      chartState.value = null
      return
    }
    chartState.value = advanceSfc(
      { steps: steps.value, transitions: transitions.value },
      {
        tags: tagValues.value,
        now: Date.now(),
        state: chartState.value ?? undefined,
        singleStep: singleStep.value
      }
    )
    result.value = null
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
}

// 注册自定义功能块：把通用算法封装为可调用功能块（白皮书 §5.6「自定义功能块」）。
function registerCustom() {
  error.value = ''
  try {
    const inputs = custom.value.inputs
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const outputs = custom.value.outputs
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    const definition = { name: custom.value.name.trim().toUpperCase(), inputs, outputs, algorithm: 'CLAMP' }
    const next = [...customBlocks.value, definition]
    controlBlockRegistry(next)
    customBlocks.value = next
  } catch (failure) {
    error.value = failure instanceof Error ? failure.message : String(failure)
  }
}

function reset() {
  runGeneration++
  trialSource.value = null
  inputReadings.value = []
  result.value = null
  chartState.value = null
  error.value = ''
}
</script>

<template>
  <div class="control-panel" :aria-busy="busy || running" :inert="busy || running || undefined">
    <div class="control-toolbar">
      <ElSelect :model-value="selectedId" :placeholder="t('scada.controlAssetSelect')" :disabled="busy || !projectId" @change="select">
        <ElOption v-for="asset in assets" :key="asset.id" :label="asset.name" :value="asset.id" />
      </ElSelect>
      <ElInput v-model="code" :placeholder="t('scada.controlAssetCode')" :disabled="busy || !!selected" style="width: 180px" />
      <ElInput v-model="name" :placeholder="t('scada.controlAssetName')" :disabled="busy" style="width: 180px" />
      <ElButton :disabled="busy" @click="create">{{ t('scada.controlAssetNew') }}</ElButton>
      <ElButton :disabled="busy || !projectId" @click="load">{{ t('scada.controlAssetReload') }}</ElButton>
      <ElButton type="primary" :loading="busy" :disabled="!projectId || !code.trim() || !name.trim() || fbdErrors.length > 0 || sfcErrors.length > 0" @click="save">{{ t('scada.controlAssetSave') }}</ElButton>
      <ElButton :disabled="busy || !selected" @click="archive">{{ t('scada.controlAssetArchive') }}</ElButton>
      <ElButton :disabled="busy || !projectId" @click="loadArchived(1)">{{ t('scada.recycleBin') }}</ElButton>
      <span v-if="dirty">{{ t('scada.controlAssetUnsaved') }}</span>
      <span v-else-if="selected">{{ t('scada.controlAssetRevision', { revision: selected.revision }) }}</span>
    </div>
    <ElAlert v-if="!projectId" :title="t('scada.controlAssetProjectRequired')" type="info" :closable="false" />
    <ElAlert v-if="persistenceError" :title="persistenceError" type="error" :closable="false" />
    <ElDialog v-model="recycleVisible" :title="t('scada.controlAssetRecycle')" width="640px">
      <ElTable :data="archived">
        <ElTableColumn prop="code" :label="t('scada.controlAssetCode')" />
        <ElTableColumn prop="name" :label="t('scada.controlAssetName')" />
        <ElTableColumn prop="revision" :label="t('scada.revision')" />
        <ElTableColumn :label="t('scada.controlAssetActions')"><template #default="{ row }"><ElButton :disabled="busy" @click="restore(row)">{{ t('scada.changeRestore') }}</ElButton></template></ElTableColumn>
      </ElTable>
      <ElPagination :current-page="recyclePage" :total="recycleTotal" :page-size="20" layout="prev, pager, next" @current-change="loadArchived" />
    </ElDialog>
    <div class="control-toolbar">
      <span class="control-hint">{{ t('scada.controlHint') }}</span>
      <ElRadioGroup v-model="map" size="small" :aria-label="t('scada.controlKind')" @change="reset">
        <ElRadioButton value="fbd">{{ t('scada.controlFbd') }}</ElRadioButton>
        <ElRadioButton value="sfc">{{ t('scada.controlSfc') }}</ElRadioButton>
      </ElRadioGroup>
      <ElCheckbox v-if="map === 'sfc'" v-model="singleStep">{{
        t('scada.controlSingleStep')
      }}</ElCheckbox>
      <ElButton :icon="Refresh" size="small" @click="reset">{{ t('scada.refresh') }}</ElButton>
      <ElButton
        :icon="VideoPlay"
        size="small"
        type="primary"
        :disabled="(map === 'fbd' ? fbdErrors : sfcErrors).length > 0"
        @click="run"
      >
        {{ t('scada.controlLocalRun') }}
      </ElButton>
      <ElButton :icon="VideoPlay" size="small" type="primary" :loading="running" :disabled="!selected || dirty || busy || running" @click="runProject">
        {{ t('scada.controlProjectRun') }}
      </ElButton>
      <span v-if="!selected || dirty" class="control-hint">{{ t('scada.controlSaveBeforeRun') }}</span>
    </div>

    <ElAlert
      v-if="(map === 'fbd' ? fbdErrors : sfcErrors).length"
      :title="(map === 'fbd' ? fbdErrors : sfcErrors).join('；')"
      type="warning"
      :closable="false"
      show-icon
    />
    <ElAlert v-if="error" :title="error" type="error" :closable="false" show-icon />

    <ElTable v-if="inputReadings.length" :data="inputReadings" size="small">
      <ElTableColumn prop="code" :label="t('scada.controlVariableBinding')" />
      <ElTableColumn prop="value" :label="t('scada.controlObservedValue')" />
      <ElTableColumn prop="quality" :label="t('scada.controlQuality')" />
    </ElTable>
    <div class="control-vars">
      <strong>{{ t('scada.controlTags') }}</strong>
      <ElTable :data="tags" size="small" class="control-table">
        <ElTableColumn :label="t('scada.controlTagName')" width="180">
          <template #default="{ row }">
            <ElInput v-model="row.key" size="small" />
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlVariableBinding')" min-width="220">
          <template #default="{ row }">
            <ElSelect v-model="row.variableId" clearable filterable size="small" :placeholder="t('scada.controlConstant')" @clear="delete row.variableId">
              <ElOption v-for="variable in variables" :key="variable.id" :value="variable.id" :label="`${variable.name} (${variable.code})`" />
            </ElSelect>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlTagValue')">
          <template #default="{ row }">
            <ElInput v-model="row.value" size="small" />
          </template>
        </ElTableColumn>
        <ElTableColumn width="70">
          <template #default="{ $index }">
            <ElButton text size="small" @click="tags.splice($index, 1)">−</ElButton>
          </template>
        </ElTableColumn>
      </ElTable>
      <ElButton size="small" @click="tags.push({ key: '', value: '' })">{{
        t('scada.controlTagAdd')
      }}</ElButton>
    </div>

    <template v-if="map === 'fbd'">
      <ElTable :data="blocks" size="small" class="control-table">
        <ElTableColumn :label="t('scada.controlBlockId')" width="110">
          <template #default="{ row }"><ElInput v-model="row.id" size="small" /></template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlBlockType')" width="220">
          <template #default="{ row }">
            <ElSelect v-model="row.type" size="small" filterable>
              <ElOptionGroup
                v-for="group in functionBlocks"
                :key="group.label"
                :label="group.label"
              >
                <ElOption
                  v-for="item in group.options"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </ElOptionGroup>
            </ElSelect>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlBlockInputs')" min-width="420">
          <template #default="{ row }">
            <div class="pin-grid">
              <div v-for="port in blockInputs(row.type)" :key="port" class="pin-row">
                <span class="pin-name mono">{{ port }}</span>
                <ElSelect
                  v-model="row.inputs[port]"
                  size="small"
                  filterable
                  allow-create
                  default-first-option
                  :placeholder="t('scada.controlPinPlaceholder')"
                >
                  <ElOption
                    v-for="source in sourceOptions"
                    :key="source.value"
                    :label="source.label"
                    :value="source.value"
                  />
                </ElSelect>
              </div>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlBlockOutput')" min-width="180">
          <template #default="{ row }">
            <span class="mono">{{ blockOutputs(row.type).join(', ') }}</span>
          </template>
        </ElTableColumn>
      </ElTable>
      <div class="control-row">
        <ElButton
          size="small"
          @click="blocks.push({ id: `b${blocks.length + 1}`, type: 'AND', inputs: {} })"
        >
          {{ t('scada.controlBlockAdd') }}
        </ElButton>
      </div>
      <div class="control-custom">
        <strong>{{ t('scada.controlCustom') }}</strong>
        <ElInput
          v-model="custom.name"
          size="small"
          class="custom-name"
          :aria-label="t('scada.controlCustom')"
        />
        <ElInput
          v-model="custom.inputs"
          size="small"
          class="custom-ports"
          placeholder="in,low,high"
        />
        <ElInput v-model="custom.outputs" size="small" class="custom-ports" placeholder="Q" />
        <ElButton size="small" @click="registerCustom">{{ t('scada.controlRegister') }}</ElButton>
      </div>
      <div v-if="result" class="control-output">
        <strong>{{ t('scada.controlOutput') }}</strong>
        <div class="mono">
          <span v-for="item in fbdOrder({ blocks }, registry)" :key="item" class="output-item">
            {{ item }} → {{ JSON.stringify(result.outputs?.[item]) }}
          </span>
        </div>
      </div>
    </template>

    <template v-else>
      <ElTable :data="steps" size="small" class="control-table">
        <ElTableColumn :label="t('scada.controlStepId')" width="110">
          <template #default="{ row }"><ElInput v-model="row.id" size="small" /></template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlStepName')" width="140">
          <template #default="{ row }"><ElInput v-model="row.name" size="small" /></template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlStepType')" width="150">
          <template #default="{ row }">
            <ElSelect v-model="row.type" size="small">
              <ElOption :label="t('scada.controlInitial')" :value="SFC_STEP_TYPES.INITIAL" />
              <ElOption :label="t('scada.controlNormal')" :value="SFC_STEP_TYPES.NORMAL" />
            </ElSelect>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlTimeout')" width="170">
          <template #default="{ row }">
            <ElInputNumber
              v-model="row.timeoutMillis"
              size="small"
              :min="0"
              :step="1000"
              controls-position="right"
            />
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlState')" min-width="140">
          <template #default="{ row }">
            <span v-if="chartState?.active.includes(row.id)" class="step-active">{{
              t('scada.controlStepActive')
            }}</span>
            <span v-else class="mono">—</span>
          </template>
        </ElTableColumn>
      </ElTable>
      <div class="control-row">
        <ElButton
          size="small"
          @click="steps.push({ id: `s${steps.length}`, name: '', type: SFC_STEP_TYPES.NORMAL })"
        >
          {{ t('scada.controlStepAdd') }}
        </ElButton>
      </div>

      <ElTable :data="transitions" size="small" class="control-table">
        <ElTableColumn :label="t('scada.controlTransition')" width="90">
          <template #default="{ row }"><ElInput v-model="row.id" size="small" /></template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlFrom')" width="130">
          <template #default="{ row }">
            <ElSelect v-model="row.from" size="small">
              <ElOption v-for="item in steps" :key="item.id" :label="item.id" :value="item.id" />
            </ElSelect>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlTo')" width="130">
          <template #default="{ row }">
            <ElSelect v-model="row.to" size="small" clearable>
              <ElOption v-for="item in steps" :key="item.id" :label="item.id" :value="item.id" />
            </ElSelect>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlCondition')" min-width="200">
          <template #default="{ row }">
            <ElInput v-model="row.condition" size="small" placeholder="#run" />
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlBranch')" width="160">
          <template #default="{ row }">
            <ElSelect v-model="row.branchType" size="small" clearable>
              <ElOption :label="t('scada.controlSelect')" :value="SFC_BRANCH_TYPES.SELECT" />
              <ElOption :label="t('scada.controlParallel')" :value="SFC_BRANCH_TYPES.PARALLEL" />
            </ElSelect>
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.controlPriority')" width="110">
          <template #default="{ row }">
            <ElInputNumber v-model="row.priority" size="small" :min="0" controls-position="right" />
          </template>
        </ElTableColumn>
      </ElTable>
      <div class="control-row">
        <ElButton
          size="small"
          @click="
            transitions.push({
              id: `t${transitions.length}`,
              from: steps[0]?.id ?? '',
              to: steps[1]?.id ?? null,
              condition: 'TRUE'
            })
          "
        >
          {{ t('scada.controlTransitionAdd') }}
        </ElButton>
      </div>

      <div v-if="chartState" class="control-output">
        <strong>{{ t('scada.controlOutput') }}</strong>
        <div class="mono">
          <span class="output-item">
            {{ t('scada.controlActiveSteps') }} {{ chartState.active.join(', ') || '—' }}
          </span>
          <span v-for="item in chartState.fired" :key="item.id" class="output-item">
            {{ item.from }} → {{ item.to ?? t('scada.controlEnded') }} ({{ item.condition }})
          </span>
          <span
            v-for="alarm in chartState.alarmsRaised"
            :key="alarm.step"
            class="output-item is-alarm"
          >
            {{ t('scada.controlTimeoutAlarm') }} {{ alarm.name }} ({{ alarm.timeoutMillis }}ms)
          </span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.control-panel {
  display: grid;
  gap: 10px;
}

.control-toolbar,
.control-row,
.control-custom,
.control-output {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.control-hint {
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.control-vars,
.control-custom {
  gap: 6px;
}

.control-vars {
  display: grid;
  gap: 6px;
}

.control-table {
  width: 100%;
}

.pin-grid {
  display: grid;
  gap: 4px;
}

.pin-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pin-name {
  width: 46px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.custom-name {
  width: 130px;
}

.custom-ports {
  width: 170px;
}

.control-output {
  gap: 10px;
  font-size: 12px;
}

.output-item {
  padding: 1px 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 3px;
  color: var(--el-text-color-regular);
}

.output-item.is-alarm {
  border-color: var(--el-color-warning);
  color: var(--el-color-warning);
}

.step-active {
  color: var(--el-color-primary);
}

.mono {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
}
</style>
