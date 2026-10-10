<script setup lang="ts">
import { computed } from 'vue'
import { findSymbol, symbolPalette, type SymbolDefinition, type SymbolState } from './catalog.mjs'

const props = defineProps<{ code: string; state?: SymbolState; catalog?: SymbolDefinition[] }>()
const symbol = computed(() => findSymbol(props.code, props.catalog))
const colors = computed(() => symbolPalette(props.state))
</script>

<template>
  <svg viewBox="0 0 128 128" aria-hidden="true" focusable="false">
    <template v-for="part in symbol.parts" :key="part.id">
      <text
        v-if="part.text !== undefined"
        :x="part.x"
        :y="part.y"
        :font-size="part.fontSize"
        :fill="colors[part.fill]"
        text-anchor="middle"
        font-family="sans-serif"
      >
        {{ part.text }}
      </text>
      <path
        v-else
        :d="part.d"
        :fill="colors[part.fill]"
        :stroke="colors[part.stroke || 'none']"
        :stroke-width="part.strokeWidth"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>
  </svg>
</template>
