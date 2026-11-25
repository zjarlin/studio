<script setup lang="ts">
import { vueSymbolRuntimeScripts } from '@scada-widgets/graphics/symbol-vue-runtime.mjs'
import { symbolPalette, type SymbolState } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { hostBuildConfiguration } from '@studio/common/components/canvas-kernel/frontend/template/build-config.mjs'
import {
    HTML_SYMBOL_BASE_STYLE,
    HTML_SYMBOL_ROOT_CLASS,
    htmlLiveDocument,
    htmlSymbolLiveViewport,
    htmlSymbolPageBaseStyle
} from '@studio/common/components/canvas-kernel/frontend/template/html-symbol.mjs'
import { appConfig } from '@ui-kit/host'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

// HTML 图元的所见即所得预览。
//
// 有脚本时必须跑起来（否则作者写的 canvas 动画在预览里是空白，等于没有所见即所得），
// 所以分两条路径：无脚本的走 `sandbox=""` 的纯排版沙箱（连 `<script>` 都没有，
// 排版结果与画布快照一致）；有脚本的走**不设 sandbox** 的实时文档
// （与运行态同一个 `htmlLiveDocument`：不设 sandbox、不下发限制性 CSP、不清洗正文）。
//
// 为什么预览也完全放开：作者在这里看到的执行环境必须就是部署后的执行环境。
// 预览用一个受限环境、运行态用另一个，只会让「预览好好的、上线白屏」变成常态；
// 图元源码就是平台作者自己写的前端代码，与 SFC playground 同一个定位。
//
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

/**
 * iframe 自身的框与相对图元盒子的缩放。
 *
 * 整页源码必须按 1440×900 真的开一个 iframe：`<foreignObject>` 里的 `@media` 可以在
 * 清洗阶段静态求值，但页面脚本里的 `matchMedia('(max-width:660px)')` 是按 iframe 的
 * 真实宽度算的，静态求值管不到。预览与画布共用这一份换算，两边才不会各看到一套构图。
 */
const frame = computed(() => {
    const page = htmlSymbolLiveViewport(props.html, props.width, props.height)
    return page ?? { width: props.width, height: props.height, scale: 1, x: 0, y: 0 }
})

const palette = computed(() => symbolPalette(props.state))
/** 源码里有没有脚本块：决定预览走「纯排版」还是「实时执行」。 */
const hasScript = computed(() => /<script\b/i.test(String(props.html ?? '')))
const document = computed(() => {
    // 有脚本时交给同一条实时文档构建：不设 sandbox、不限制 CSP、不清洗正文，
    // 作者在这里看到的执行环境就是部署后的执行环境。
    if (hasScript.value) {
        try {
            return htmlLiveDocument({
                html: props.html,
                width: props.width,
                height: props.height,
                palette: palette.value,
                runtimeScripts: vueSymbolRuntimeScripts(props.html),
                buildConfig: hostBuildConfiguration(appConfig)
            }).document
        } catch {
            // 构建失败（存储快照形状错等）回落到静态排版，错误信息由编辑器下方给出。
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
    // 整页源码按真实设计视口开 iframe（与运行态同一个 htmlLiveDocument + 外层缩放），
    // 所以这里只固定容器的几何，不再自己缩放——页面脚本据此判定视口宽度。
    const pageStyle = htmlSymbolPageBaseStyle(props.html)
    return `<!doctype html><html><head><meta charset="utf-8"><style>${HTML_SYMBOL_BASE_STYLE}${pageStyle}${variables}</style></head><body class="${HTML_SYMBOL_ROOT_CLASS}">${props.html}</body></html>`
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
        <!-- 图元盒子（props.width×props.height）居中缩放，内部再按设计视口 contain。 -->
        <div class="html-symbol-stage__box" :style="{
            width: width + 'px',
            height: height + 'px',
            transform: `translate(-50%, -50%) scale(${scale})`
        }">
            <div class="html-symbol-stage__page" :style="{
                width: frame.width + 'px',
                height: frame.height + 'px',
                transform: `translate(${frame.x}px, ${frame.y}px) scale(${frame.scale})`
            }">
                <!--
          `sandbox` 是 IFrameElement 上**只读的 DOMTokenList**，不是普通字符串属性：
          `:sandbox="undefined"` 不会移除它，Vue 走 DOM 属性赋值后落成
          `sandbox="undefined"`（浏览器只打一行「invalid sandbox flag」，属性照样生效，
          于是实时文档里的脚本全被拦掉、预览一片空白）。要「不设 sandbox」只能在
          绑定的对象里**根本不带这个键**，所以这里用条件 `v-bind`。
        -->
                <iframe class="html-symbol-stage__frame" v-bind="hasScript ? {} : { sandbox: '' }" :srcdoc="document"
                    title="HTML 图元预览" />
            </div>
        </div>
    </div>
</template>

<style scoped>
.html-symbol-stage {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
}

.html-symbol-stage__box {
    position: absolute;
    top: 50%;
    left: 50%;
    transform-origin: center center;
    overflow: hidden;
}

.html-symbol-stage__page {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    overflow: hidden;
}

.html-symbol-stage__frame {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
    background: transparent;
    pointer-events: none;
}
</style>
