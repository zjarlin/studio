<script setup lang="ts">
import { computed } from 'vue'
import { findSymbol, type SymbolDefinition, type SymbolState } from '@scada-kernel/graphics/catalog.mjs'
import {
  isHtmlSymbol,
  resolveSymbolHtml,
  resolveSymbolParts
} from '@canvas-kernel/template/symbol-runtime.mjs'
import { htmlSymbolDataUrl } from '@canvas-kernel/template/html-symbol.mjs'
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
// HTML 图元缩略图用同一份 foreignObject 快照，与画布上那张图完全一致。
const htmlImage = computed(() => {
  if (!isHtmlSymbol(symbol.value)) return ''
  const { html } = resolveSymbolHtml(symbol.value, props.config)
  return html ? htmlSymbolDataUrl({ html, width: symbol.value.width, height: symbol.value.height }) : ''
})
</script>

<template>
  <img
    v-if="htmlImage"
    class="symbol-preview__html"
    :src="htmlImage"
    :width="symbol.width"
    :height="symbol.height"
    alt=""
  />
  <SymbolParts v-else :parts="parts" :state="state" :width="symbol.width" :height="symbol.height" />
</template>

<style scoped>
.symbol-preview__html {
  display: block;
  max-width: 100%;
  max-height: 100%;
}
</style>
