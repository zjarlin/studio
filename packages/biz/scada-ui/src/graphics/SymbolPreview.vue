<script setup lang="ts">
import { computed } from 'vue'
import { findSymbol, type SymbolDefinition, type SymbolState } from './catalog.mjs'
import { resolveSymbolParts } from '../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import SymbolParts from './SymbolParts.vue'

const props = withDefaults(
  defineProps<{
    code: string
    state?: SymbolState
    catalog?: SymbolDefinition[]
    /** 节点的参数覆盖；模板图元按它求值，缩略图与画布显示一致。 */
    config?: Record<string, unknown>
  }>(),
  { state: 'idle', config: () => ({}) }
)
const symbol = computed(() => findSymbol(props.code, props.catalog))
// 与画布共用同一个求值入口，预览不会出现「缩略图默认参数、画布节点参数」的偏差。
const parts = computed(() => resolveSymbolParts(symbol.value, props.config).parts)
</script>

<template>
  <SymbolParts :parts="parts" :state="state" :width="symbol.width" :height="symbol.height" />
</template>
