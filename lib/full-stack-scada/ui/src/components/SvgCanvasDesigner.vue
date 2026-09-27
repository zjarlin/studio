<script lang="ts" setup>
import type {
  ScadaAction,
  ScadaDataBinding,
  ScadaEventBinding,
  ScadaEventType,
  ScadaScreenDocument,
  ScadaSvgElement,
  ScadaValueSource
} from '../types/scada'
import { createEmptySvg, ensureSvgIds, mergeElementBindings } from '../composables/useSvgDocument'

const props = defineProps<{
  modelValue: ScadaScreenDocument
  width: number
  height: number
  background: string
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: ScadaScreenDocument): void
  (event: 'select', value: ScadaSvgElement | null): void
}>()

const canvasRef = ref<HTMLDivElement | null>(null)
const selectedId = ref<string>('')
let lastSvgSource = ''
const svgSource = computed(() => props.modelValue.rootSvg || createEmptySvg(props.width, props.height))
const elements = computed(() => props.modelValue.elements)

const selectedElement = computed(() =>
  elements.value.find((element) => element.elementId === selectedId.value) || null
)

const emitDocument = (patch: Partial<ScadaScreenDocument>) => {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}

const refreshElements = () => {
  const svg = ensureSvgIds(svgSource.value)
  const nextElements = mergeElementBindings(svg, elements.value)
  lastSvgSource = svg
  emitDocument({ rootSvg: svg, elements: nextElements })
}

const uploadSvg = async (file: File) => {
  const content = await file.text()
  const svg = ensureSvgIds(content)
  const nextElements = mergeElementBindings(svg, elements.value)
  selectedId.value = ''
  emitDocument({ rootSvg: svg, elements: nextElements })
}

const selectElement = (elementId: string) => {
  selectedId.value = elementId
  emit('select', elements.value.find((element) => element.elementId === elementId) || null)
}

const handleCanvasClick = (event: MouseEvent) => {
  const target = event.target as Element | null
  if (!target) return
  const element = target.closest('[data-scada-id]')
  const elementId = element?.getAttribute('data-scada-id') || ''
  if (elementId) selectElement(elementId)
}

const updateElement = (patch: Partial<ScadaSvgElement>) => {
  if (!selectedElement.value) return
  const next = elements.value.map((element) =>
    element.elementId === selectedElement.value?.elementId ? { ...element, ...patch } : element
  )
  emitDocument({ elements: next })
}

const addDataBinding = () => {
  if (!selectedElement.value) return
  const binding: ScadaDataBinding = {
    source: { kind: 'VARIABLE', variableKey: '' },
    target: 'text',
    fallback: ''
  }
  updateElement({ dataBindings: [...selectedElement.value.dataBindings, binding] })
}

const removeDataBinding = (index: number) => {
  if (!selectedElement.value) return
  updateElement({ dataBindings: selectedElement.value.dataBindings.filter((_, i) => i !== index) })
}

const addEventBinding = () => {
  if (!selectedElement.value) return
  const binding: ScadaEventBinding = { event: 'CLICK', actions: [] }
  updateElement({ eventBindings: [...selectedElement.value.eventBindings, binding] })
}

const removeEventBinding = (index: number) => {
  if (!selectedElement.value) return
  updateElement({ eventBindings: selectedElement.value.eventBindings.filter((_, i) => i !== index) })
}

const addAction = (binding: ScadaEventBinding) => {
  const action: ScadaAction = { type: 'SET_VARIABLE', source: { kind: 'VARIABLE', variableKey: '' } }
  binding.actions.push(action)
  updateElement({ eventBindings: [...selectedElement.value!.eventBindings] })
}

const removeAction = (binding: ScadaEventBinding, index: number) => {
  binding.actions.splice(index, 1)
  updateElement({ eventBindings: [...selectedElement.value!.eventBindings] })
}

const setSourceKind = (source: ScadaValueSource, kind: ScadaValueSource['kind']) => {
  source.kind = kind
}

watch(svgSource, (value) => {
  if (value === lastSvgSource) return
  if (elements.value.length === 0) refreshElements()
})
onMounted(() => refreshElements())
</script>

<template>
  <div class="scada-designer">
    <div class="scada-designer__toolbar">
      <input type="file" accept="image/svg+xml,.svg" @change="(event) => uploadSvg((event.target as HTMLInputElement).files?.[0]!)" />
      <span>已识别 {{ elements.length }} 个 SVG 元素</span>
    </div>
    <div class="scada-designer__body">
      <div ref="canvasRef" class="scada-designer__canvas" @click="handleCanvasClick">
        <div class="scada-designer__stage" :style="{ background }" v-html="svgSource" />
      </div>
      <aside class="scada-designer__properties">
        <template v-if="selectedElement">
          <div class="scada-designer__property-title">{{ selectedElement.name }}</div>
          <el-form label-position="top" size="small">
            <el-form-item label="元素名称">
              <el-input v-model="selectedElement.name" @change="updateElement({ name: selectedElement!.name })" />
            </el-form-item>
          </el-form>

          <div class="scada-designer__section">
            <div class="scada-designer__section-head">
              <span>数据绑定</span>
              <el-button size="small" @click="addDataBinding">新增</el-button>
            </div>
            <div v-for="(binding, index) in selectedElement.dataBindings" :key="`data-${index}`" class="scada-designer__card">
              <el-select v-model="binding.source.kind" size="small" @change="setSourceKind(binding.source, binding.source.kind)">
                <el-option label="变量" value="VARIABLE" />
                <el-option label="设备属性" value="DEVICE_PROPERTY" />
                <el-option label="表达式" value="EXPRESSION" />
              </el-select>
              <el-input
                v-if="binding.source.kind === 'VARIABLE'"
                v-model="binding.source.variableKey"
                size="small"
                placeholder="变量名"
              />
              <template v-else-if="binding.source.kind === 'DEVICE_PROPERTY'">
                <el-input v-model="binding.source.deviceId" size="small" placeholder="设备 ID" />
                <el-input v-model="binding.source.propertyKey" size="small" placeholder="属性 Key" />
              </template>
              <el-input v-else v-model="binding.source.expression" size="small" placeholder="表达式" />
              <el-select v-model="binding.target" size="small">
                <el-option label="文本" value="text" />
                <el-option label="值" value="value" />
                <el-option label="可见性" value="visible" />
              </el-select>
              <el-button link type="danger" @click="removeDataBinding(index)">删除</el-button>
            </div>
          </div>

          <div class="scada-designer__section">
            <div class="scada-designer__section-head">
              <span>事件绑定</span>
              <el-button size="small" @click="addEventBinding">新增</el-button>
            </div>
            <div v-for="(binding, index) in selectedElement.eventBindings" :key="`event-${index}`" class="scada-designer__card">
              <el-select v-model="binding.event" size="small">
                <el-option label="点击" value="CLICK" />
                <el-option label="双击" value="DOUBLE_CLICK" />
                <el-option label="按下" value="POINTER_DOWN" />
                <el-option label="抬起" value="POINTER_UP" />
                <el-option label="值变化" value="CHANGE" />
              </el-select>
              <div v-for="(action, actionIndex) in binding.actions" :key="`action-${actionIndex}`" class="scada-designer__action">
                <el-select v-model="action.type" size="small">
                  <el-option label="设备写入" value="WRITE_DEVICE" />
                  <el-option label="设置变量" value="SET_VARIABLE" />
                  <el-option label="运行流程" value="RUN_FLOW" />
                  <el-option label="切换画面" value="OPEN_SCREEN" />
                  <el-option label="运行流程" value="RUN_FLOW" />
                </el-select>
                <el-input v-if="action.type === 'WRITE_DEVICE'" v-model="action.target" size="small" placeholder="设备ID.属性Key" />
                <el-input v-else-if="action.type === 'SET_VARIABLE'" v-model="action.target" size="small" placeholder="变量名" />
                <el-input v-else-if="action.type === 'RUN_FLOW'" v-model="action.flowKey" size="small" placeholder="流程 Key" />
                <el-input v-else-if="action.type === 'OPEN_SCREEN'" v-model="action.screenKey" size="small" placeholder="画面 Key" />
                <el-button link type="danger" @click="removeAction(binding, actionIndex)">删除</el-button>
              </div>
              <div class="scada-designer__section-head">
                <el-button size="small" @click="addAction(binding)">新增动作</el-button>
                <el-button link type="danger" @click="removeEventBinding(index)">删除事件</el-button>
              </div>
            </div>
          </div>
        </template>
        <el-empty v-else description="在画布中选择 SVG 元素" />
      </aside>
    </div>
  </div>
</template>

<style scoped>
.scada-designer {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 220px);
  min-height: 560px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}

.scada-designer__toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
}

.scada-designer__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  min-height: 0;
  flex: 1;
}

.scada-designer__canvas {
  overflow: auto;
  padding: 24px;
  background: #f4f5f7;
}

.scada-designer__stage {
  width: max-content;
  min-width: 100%;
  min-height: 100%;
}

.scada-designer__stage :deep(svg) {
  display: block;
  max-width: none;
}

.scada-designer__stage :deep([data-scada-id]) {
  cursor: pointer;
}

.scada-designer__stage :deep([data-scada-id]:hover) {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.scada-designer__properties {
  overflow: auto;
  padding: 12px;
  border-left: 1px solid var(--el-border-color-lighter);
  background: #fff;
}

.scada-designer__property-title {
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 12px;
}

.scada-designer__section {
  margin-top: 16px;
}

.scada-designer__section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
}

.scada-designer__card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  margin-bottom: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.scada-designer__action {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px;
  background: var(--el-fill-color-lighter);
  border-radius: 4px;
}
</style>
