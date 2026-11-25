<script setup lang="ts">
import { findSymbol, type SymbolDefinition, type SymbolState } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import { htmlSymbolDataUrl } from '@studio/common/components/canvas-kernel/frontend/template/html-symbol.mjs'
import {
    hasHtmlScript,
    isHtmlSymbol,
    isLiveVueSymbol,
    resolveSymbolHtml,
    resolveSymbolParts
} from '@studio/common/components/canvas-kernel/frontend/template/symbol-runtime.mjs'
import { computed } from 'vue'
import HtmlSymbolStage from './HtmlSymbolStage.vue'
import SymbolParts from './SymbolParts.vue'

const props = withDefaults(
    defineProps<{
        code: string
        state?: SymbolState
        /**
         * 图元目录：必填。几何来自数据库，内核不再内置，缩略图没有目录就取不到图元；
         * 漏传时 `findSymbol` 直接抛错，不静默换成另一套内置形状。
         */
        catalog: SymbolDefinition[]
        /** 节点的参数覆盖；模板图元按它求值，缩略图与画布显示一致。 */
        config?: Record<string, unknown>
    }>(),
    { state: 'idle', config: () => ({}) }
)
const symbol = computed(() => findSymbol(props.code, props.catalog))
// 与画布共用同一个求值入口，预览不会出现「缩略图默认参数、画布节点参数」的偏差。
const parts = computed(() => resolveSymbolParts(symbol.value, props.config).parts)

/**
 * 哪些图元的一条静态快照是不够的。
 *
 * - **Vue 图元**（单文件 `vueSource` 或多文件 `sourcePackage`）：资产里的
 *   `html.source` 已经是编译产物（`<div id="symbol-vue-root">` + 脚本），快照只能
 *   拍到一个空壳；
 * - **带 `<script>` 的 HTML 图元**：快照把脚本清洗掉了，`<canvas>` 必然是空白。
 *
 * 这两类必须走实时 iframe，否则「组件库」看到的是一格空白 —— 而这一页存在的
 * 全部意义就是「看一眼这个图元最小可用长什么样」。
 */
const live = computed(() => isLiveVueSymbol(symbol.value) || hasHtmlScript(symbol.value))

/**
 * 实时渲染用的源码。
 *
 * Vue 图元直接用资产里的编译产物：它已经是自包含文档（内联 Vue 运行时 +
 * importmap + module），再走一遍插值只会把作者代码里的 `{{ }}` 误求值。
 * HTML 图元则要按当前参数/状态求值一次，并保留脚本（`keepScripts`）。
 */
const liveHtml = computed(() => {
    if (!live.value) return ''
    if (isLiveVueSymbol(symbol.value)) return String(symbol.value.html?.source ?? '')
    const resolved = resolveSymbolHtml(symbol.value, props.config, { state: props.state }, { keepScripts: true })
    return resolved.failed ? '' : resolved.html
})

// HTML 图元缩略图用同一份 foreignObject 快照，与画布上那张图完全一致。
const htmlImage = computed(() => {
    if (!isHtmlSymbol(symbol.value) || live.value) return ''
    const { html } = resolveSymbolHtml(symbol.value, props.config)
    return html ? htmlSymbolDataUrl({ html, width: symbol.value.width, height: symbol.value.height }) : ''
})
</script>

<template>
    <!-- 活体优先：Vue 图元与带脚本的 HTML 图元只有在真实浏览上下文里才画得出来。 -->
    <HtmlSymbolStage v-if="liveHtml" :html="liveHtml" :width="symbol.width" :height="symbol.height" :state="state" />
    <img v-else-if="htmlImage" class="symbol-preview__html" :src="htmlImage" :width="symbol.width"
        :height="symbol.height" alt="" />
    <SymbolParts v-else :parts="parts" :state="state" :width="symbol.width" :height="symbol.height" />
</template>

<style scoped>
.symbol-preview__html {
    display: block;
    max-width: 100%;
    max-height: 100%;
}
</style>
