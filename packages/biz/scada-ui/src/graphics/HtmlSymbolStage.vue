<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  HTML_SYMBOL_BASE_STYLE,
  HTML_SYMBOL_ROOT_CLASS,
  htmlLiveDocument
} from '../../../../common/canvas-kernel/src/template/html-symbol.mjs'
import { symbolPalette, type SymbolState } from './catalog.mjs'
import { vueSymbolRuntimeScripts } from './symbol-vue-runtime.mjs'

// HTML 图元的所见即所得预览。
//
// 有脚本时必须跑起来（否则作者写的 canvas 动画在预览里是空白，等于没有所见即所得），
// 所以分两条路径：无脚本的走 `sandbox=""` 的纯排版沙箱；有脚本的走
// `sandbox="allow-scripts"` + 文档内 CSP 的实时沙箱（与运行态同一个 htmlLiveDocument）。
// 两条路径都用 iframe 而不是 v-html：图元的 body/html 选择器与全局字体不会污染工作台，
// 也不需要 html-in-canvas 新 API（Electron 与旧 Chromium 都要能显示）。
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
/** 源码里有没有脚本块：决定预览走「纯排版」还是「实时执行」。 */
const hasScript = computed(() => /<script\b/i.test(String(props.html ?? '')))
const document = computed(() => {
  // 有脚本时交给同一条实时文档构建：CSP 与沙箱边界和运行态完全一致，
  // 作者在这里看到的执行环境就是部署后的执行环境。
  if (hasScript.value) {
    try {
      return htmlLiveDocument({
        html: props.html,
        width: props.width,
        height: props.height,
        palette: palette.value,
        runtimeScripts: vueSymbolRuntimeScripts(props.html)
      }).document
    } catch {
      // 构建失败（外部资源等）回落到静态排版，错误信息由编辑器下方给出。
    }
  }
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
// 按 contain 展示完整画面；高度取不到时按宽度兜底。
let observer: ResizeObserver | undefined
function measure() {
  const element = host.value
  if (!element) return
  const availableWidth = element.clientWidth || props.width
  const availableHeight = element.clientHeight || availableWidth * (props.height / props.width)
  scale.value = Math.min(availableWidth / props.width, availableHeight / props.height)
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
        transform: `translate(-50%, -50%) scale(${scale})`
      }"
      :sandbox="hasScript ? 'allow-scripts' : ''"
      referrerpolicy="no-referrer"
      :srcdoc="document"
      title="HTML 图元预览"
    />
  </div>
</template>

<style scoped>
.html-symbol-stage {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
.html-symbol-stage__frame {
  position: absolute;
  top: 50%;
  left: 50%;
  border: 0;
  display: block;
  transform-origin: center center;
  background: transparent;
  pointer-events: none;
}
</style>
