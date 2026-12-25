<script setup lang="ts">
import { UiSplitter, UiSplitterPanel } from '@zjarlin/ui-overlay'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SplitPaneBreakpoints } from './types.ts'

defineOptions({ name: 'SplitPane' })

const props = withDefaults(
  defineProps<{
    /** 固定侧宽度（`side="start"` 时是左栏，`side="end"` 时是右栏 / 下栏）。 */
    size?: string | number
    min?: string | number
    max?: string | number
    /**
     * 固定侧是哪一边。
     *
     * 页面常见「左列表固定 + 右内容自适应」，内层又常见「左画布自适应 + 右属性固定」；
     * 只认 start 会让第二种情况把 `size` 写到错误的一边。
     */
    side?: 'start' | 'end'
    /** 收起固定侧（`v-model:collapsed`）。 */
    collapsed?: boolean
    /** 容器窄于 `breakpoints.stack` 时改上下分栏。 */
    breakpoints?: SplitPaneBreakpoints
    /** 是否允许拖动分隔条。 */
    resizable?: boolean
    /** 是否显示固定侧的折叠按钮。 */
    collapsible?: boolean
    /** 分栏整体的可访问名称。 */
    ariaLabel?: string
  }>(),
  {
    size: '268px',
    side: 'start',
    collapsed: false,
    resizable: true,
    collapsible: true
  }
)
const emit = defineEmits<{
  'update:size': [value: string | number]
  'update:collapsed': [value: boolean]
}>()

const root = ref<HTMLElement>()
const stacked = ref(false)
let observer: ResizeObserver | undefined

const stackAt = computed(() => props.breakpoints?.stack ?? 0)
const sized = computed(() => (props.collapsed ? 0 : props.size))
// `UiSplitterPanel` 会把传进来的 `size` 按 `min` 夹住：收起时只把 size 写成 0，
// 会被 min（例如 200px）立刻抬回去，表现为「点了折叠又弹开」。所以收起期间
// min 也必须一起降到 0，展开时再恢复调用方的值。
const sizedMin = computed(() => (props.collapsed ? 0 : props.min))

function measure() {
  const width = root.value?.clientWidth ?? 0
  stacked.value = stackAt.value > 0 && width > 0 && width < stackAt.value
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'undefined' || !root.value) return
  observer = new ResizeObserver(measure)
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())
watch(stackAt, measure)

function onSize(value: string | number) {
  // 收起时组件把固定侧写成 0；这不是用户拖动，不能把 0 覆盖回调用方的 size。
  // 首次点折叠按钮时 `props.collapsed` 还是 false，所以判据只能是 `value === 0`：
  // 若等父组件把 collapsed 传回来再拦，0 已经先写进 `v-model:size` 了。
  if (value === 0 || value === '0') {
    emit('update:collapsed', true)
    return
  }
  emit('update:size', value)
  if (props.collapsed) emit('update:collapsed', false)
}

function onStartSize(value: string | number) {
  if (props.side === 'start') onSize(value)
}

function onEndSize(value: string | number) {
  if (props.side === 'end') onSize(value)
}

function onCollapse(_index: number, type: 'start' | 'end') {
  if (props.side === 'start' && type === 'start') emit('update:collapsed', !props.collapsed)
  else if (props.side === 'end' && type === 'end') emit('update:collapsed', !props.collapsed)
}
</script>

<template>
  <div ref="root" class="split-pane flex min-h-0 min-w-0">
    <UiSplitter class="split-pane__splitter min-h-0 min-w-0 flex-1" :layout="stacked ? 'vertical' : 'horizontal'" :aria-label="ariaLabel" @collapse="onCollapse">
      <UiSplitterPanel
        :size="side === 'start' ? sized : undefined"
        :min="side === 'start' ? sizedMin : undefined"
        :max="side === 'start' ? max : undefined"
        :resizable="resizable"
        :collapsible="collapsible && side === 'start'"
        class="min-h-0 min-w-0 overflow-hidden"
        @update:size="onStartSize"
      >
        <slot name="start" />
      </UiSplitterPanel>
      <UiSplitterPanel
        :size="side === 'end' ? sized : undefined"
        :min="side === 'end' ? min : undefined"
        :max="side === 'end' ? max : undefined"
        :resizable="resizable"
        :collapsible="collapsible && side === 'end'"
        class="min-h-0 min-w-0 overflow-hidden"
        @update:size="onEndSize"
      >
        <slot name="end" />
      </UiSplitterPanel>
    </UiSplitter>
  </div>
</template>
