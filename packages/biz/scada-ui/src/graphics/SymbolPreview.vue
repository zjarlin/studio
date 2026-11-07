<script setup lang="ts">
import { computed } from 'vue'
import { findSymbol, type SymbolDefinition, type SymbolState } from './catalog.mjs'
import SymbolParts from './SymbolParts.vue'

const props = defineProps<{ code: string; state?: SymbolState; catalog?: SymbolDefinition[] }>()
const symbol = computed(() => findSymbol(props.code, props.catalog))
</script>

<template>
  <SymbolParts :parts="symbol.parts" :state="state" :width="symbol.width" :height="symbol.height" />
</template>
