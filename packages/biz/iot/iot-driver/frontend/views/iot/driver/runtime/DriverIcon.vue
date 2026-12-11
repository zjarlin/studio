<script setup lang="ts">
import { computed } from 'vue'
import { withAlphaOf, type DriverFamily } from './driver-icons.ts'

/**
 * 驱动族图标：品牌色底 + 几何字形。
 *
 * 只接收**已解析好的族**，不在组件里再看协议名 —— 族与协议的映射只有
 * `driverFamilyOf()` 一份，组件多一条推导路径就会多一处跑偏的机会。
 */
const props = withDefaults(defineProps<{ family: DriverFamily; size?: number }>(), { size: 44 })

const shapes = computed(() =>
  props.family.glyph.map((shape) => ({ d: shape.d, stroke: shape.stroke ?? 0 }))
)

const boxStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  color: props.family.color,
  backgroundColor: withAlphaOf(props.family.color, 0.12),
  borderColor: withAlphaOf(props.family.color, 0.3)
}))

const glyphSize = computed(() => Math.round(props.size * 0.6))
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center border border-solid"
    :style="[boxStyle, { borderRadius: `${Math.round(size * 0.29)}px` }]"
    :title="family.label"
    aria-hidden="true"
  >
    <svg :width="glyphSize" :height="glyphSize" viewBox="0 0 24 24">
      <path
        v-for="(shape, index) in shapes"
        :key="index"
        :d="shape.d"
        :fill="shape.stroke > 0 ? 'none' : 'currentColor'"
        :stroke="shape.stroke > 0 ? 'currentColor' : 'none'"
        :stroke-width="shape.stroke > 0 ? shape.stroke : undefined"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  </span>
</template>
