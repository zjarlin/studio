<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { HTML_SYMBOL_BASE_STYLE } from '../../../../common/canvas-kernel/src/template/html-symbol.mjs'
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
  return `<!doctype html><html><head><meta charset="utf-8"><style>${HTML_SYMBOL_BASE_STYLE}${variables}</style></head><body>${props.html}</body></html>`
})

// 按容器实宽缩放，而不是拉伸 iframe：128 基准的排版在任何面板宽度下比例一致。
function measure() {
  const element = host.value
  if (!element) return
  const available = element.clientWidth || props.width
  scale.value = Math.min(1, available / props.width)
}
watch(() => [props.width, props.html], measure, { immediate: true })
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
