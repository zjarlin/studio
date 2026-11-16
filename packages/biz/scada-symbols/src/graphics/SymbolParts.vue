<script setup lang="ts">
import { computed } from 'vue'
import { symbolPalette, type SymbolPart, type SymbolState } from '@scada-kernel/graphics/catalog.mjs'

// 单一渲染实现：图库缩略图、模板预览与实时图元都走这里，避免出现第二份 SVG 模板。
const props = withDefaults(
  defineProps<{
    parts: SymbolPart[]
    state?: SymbolState
    width?: number
    height?: number
  }>(),
  { state: 'idle', width: 128, height: 128 }
)

const colors = computed(() => symbolPalette(props.state))
// 模板可以直接写十六进制色；调色板 token 解析不到时按原值透传。
const tone = (value?: string) => colors.value[value ?? 'none'] ?? value ?? 'none'
</script>

<template>
  <svg
    :viewBox="`0 0 ${width} ${height}`"
    :width="width"
    :height="height"
    aria-hidden="true"
    focusable="false"
  >
    <template v-for="part in parts" :key="part.id">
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
        :fill="tone(part.fill)"
        text-anchor="middle"
        font-family="sans-serif"
      >
        {{ part.text }}
      </text>
      <path
        v-else
        :d="part.d"
        :fill="tone(part.fill)"
        :stroke="tone(part.stroke)"
        :stroke-width="part.strokeWidth"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </template>
  </svg>
</template>
