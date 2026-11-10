<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  HTML_SYMBOL_BASE_STYLE,
  HTML_SYMBOL_ROOT_CLASS
} from '../../../../common/canvas-kernel/src/template/html-symbol.mjs'
import { symbolPalette, type SymbolState } from './catalog.mjs'

// HTML 图元的所见即所得预览：把清洗后的 HTML 放进无脚本沙箱 iframe 排版。
// 不用 v-html 直接插进宿主 DOM——图元样式（body/html 选择器、全局字体）会污染工作台；
// 也不用 html-in-canvas 新 API，Electron 与旧 Chromium 都要能显示。
const props = withDefaults(
  defineProps<{
    html: string
    width?: number
    height?: number
    state?: SymbolState
  }>(),
  { width: 128, height: 128, state: 'idle' }
)

const host = ref<HTMLDivElement>()
const scale = ref(1)

const palette = computed(() => symbolPalette(props.state))
const document = computed(() => {
  const variables = Object.entries({
    '--sym-body': palette.value.body,
    '--sym-outline': palette.value.outline,
    '--sym-muted': palette.value.muted,
    '--sym-accent': palette.value.accent,
    '--sym-accent-dim': palette.value.accentDim,
    '--sym-warm': palette.value.warm
  })
    .map(([name, value]) => `${name}:${value};`)
    .join('')
  // body 带图元根类名：整段网页里的 body/root 样式在清洗阶段已改写到这个类上。
  return `<!doctype html><html><head><meta charset="utf-8"><style>${HTML_SYMBOL_BASE_STYLE}${variables}</style></head><body class="${HTML_SYMBOL_ROOT_CLASS}">${props.html}</body></html>`
})

// 预览按容器等比放大/缩小，而不是锁死在 128px：图元铺满面板，同时不拉伸排版。
// 用 cover 而不是 contain——舞台本身带天空/沙滩留白，常规面板比例下只会裁到留白，
// 画面主体仍然完整；高度取不到时按宽度兜底，兼容只给宽度、高度自适应的宿主。
let observer: ResizeObserver | undefined
function measure() {
  const element = host.value
  if (!element) return
  const availableWidth = element.clientWidth || props.width
  const availableHeight = element.clientHeight || availableWidth * (props.height / props.width)
  scale.value = Math.max(
    0.1,
    Math.max(availableWidth / props.width, availableHeight / props.height)
  )
}
watch(() => [props.width, props.height, props.html], measure, { immediate: true })
onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && host.value) {
    observer = new ResizeObserver(measure)
    observer.observe(host.value)
  }
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="host" class="html-symbol-stage">
    <iframe
      class="html-symbol-stage__frame"
      :style="{
        width: width + 'px',
        height: height + 'px',
        transform: `scale(${scale})`
      }"
      sandbox=""
      referrerpolicy="no-referrer"
      :srcdoc="document"
      title="HTML 图元预览"
    />
  </div>
</template>

<style scoped>
.html-symbol-stage {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.html-symbol-stage__frame {
  border: 0;
  display: block;
  transform-origin: center center;
  background: transparent;
  pointer-events: none;
}
</style>
