<script lang="ts" setup>
import type {
  JsonValue,
  ScadaAction,
  ScadaEventType,
  ScadaScreenDocument,
  ScadaValueSource
} from '../types/scada'
import { createEmptySvg } from '../composables/useSvgDocument'

const props = defineProps<{
  document: ScadaScreenDocument
  width: number
  height: number
  background: string
  values: Record<string, JsonValue>
}>()

const emit = defineEmits<{
  (event: 'action', actions: ScadaAction[]): void
}>()

const canvasRef = ref<HTMLDivElement | null>(null)
const svgSource = computed(() => props.document.rootSvg || createEmptySvg(props.width, props.height))

const sourceValue = (source: ScadaValueSource): JsonValue => {
  if (source.kind === 'VARIABLE' && source.variableKey) return props.values[source.variableKey] ?? null
  if (source.kind === 'DEVICE_PROPERTY' && source.deviceId && source.propertyKey) {
    return props.values[`${source.deviceId}.${source.propertyKey}`] ?? null
  }
  if (source.kind === 'EXPRESSION' && source.expression) {
    const expression = source.expression.trim()
    if (expression in props.values) return props.values[expression]
    const number = Number(expression)
    return Number.isNaN(number) ? expression : number
  }
  return null
}

const applyBindings = () => {
  const root = canvasRef.value
  if (!root) return
  props.document.elements.forEach((element) => {
    const target = root.querySelector(`[data-scada-id="${CSS.escape(element.elementId)}"]`)
    if (!target) return
    element.dataBindings.forEach((binding) => {
      const value = sourceValue(binding.source)
      if (binding.target === 'text') {
        target.textContent = value == null ? '' : String(value)
      } else if (binding.target === 'value') {
        target.setAttribute('data-value', value == null ? '' : String(value))
      } else if (binding.target === 'visible') {
        target.setAttribute('visibility', value ? 'visible' : 'hidden')
      }
    })
    element.styleBindings.forEach((binding) => {
      const value = sourceValue(binding.source)
      const mapped = binding.mapping[String(value)] || binding.fallback
      if (mapped) target.setAttribute(binding.property, mapped)
    })
  })
}

const handleEvent = (event: Event) => {
  const target = (event.target as Element | null)?.closest('[data-scada-id]')
  if (!target) return
  const elementId = target.getAttribute('data-scada-id') || ''
  const element = props.document.elements.find((item) => item.elementId === elementId)
  if (!element) return
  const eventType = toEventType(event.type)
  const actions = element.eventBindings
    .filter((binding) => binding.event === eventType)
    .flatMap((binding) => binding.actions)
  if (actions.length > 0) emit('action', actions)
}

const toEventType = (type: string): ScadaEventType => {
  if (type === 'click') return 'CLICK'
  if (type === 'dblclick') return 'DOUBLE_CLICK'
  if (type === 'pointerdown') return 'POINTER_DOWN'
  if (type === 'pointerup') return 'POINTER_UP'
  if (type === 'change') return 'CHANGE'
  if (type === 'mouseenter') return 'ENTER'
  if (type === 'mouseleave') return 'LEAVE'
  return 'CLICK'
}

watch(
  () => props.values,
  () => nextTick(applyBindings),
  { deep: true }
)

watch(svgSource, () => nextTick(applyBindings))

onMounted(() => nextTick(applyBindings))
</script>

<template>
  <div class="scada-runtime" :style="{ background }">
    <div
      ref="canvasRef"
      class="scada-runtime__stage"
      v-html="svgSource"
      @click="handleEvent"
      @dblclick="handleEvent"
      @pointerdown="handleEvent"
      @pointerup="handleEvent"
      @mouseenter="handleEvent"
      @mouseleave="handleEvent"
    />
  </div>
</template>

<style scoped>
.scada-runtime {
  width: 100%;
  height: 100%;
  overflow: auto;
}

.scada-runtime__stage {
  width: max-content;
  min-width: 100%;
  min-height: 100%;
}

.scada-runtime__stage :deep(svg) {
  display: block;
  max-width: none;
}

.scada-runtime__stage :deep([data-scada-id]) {
  cursor: pointer;
}
</style>
