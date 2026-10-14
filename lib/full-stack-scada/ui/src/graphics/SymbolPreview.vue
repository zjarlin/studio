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
      <image
        v-if="part.image !== undefined"
        :href="part.image"
        :x="part.x"
        :y="part.y"
        :width="part.width"
        :height="part.height"
        preserveAspectRatio="xMidYMid meet"
      />
      <text
        v-else-if="part.text !== undefined"
        :x="part.x"
        :y="part.y"
        :font-size="part.fontSize"
        :fill="colors[part.fill ?? 'none']"
        text-anchor="middle"
        font-family="sans-serif"
      >
        {{ part.text }}
      </text>
      <path
        v-else
        :d="part.d"
        :fill="colors[part.fill ?? 'none']"
        :stroke="colors[part.stroke || 'none']"
        :stroke-width="part.strokeWidth"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>
  </svg>
</template>
