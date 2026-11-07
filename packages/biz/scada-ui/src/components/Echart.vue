<script setup lang="ts">
// 画布模块自带的最小 ECharts 容器：只依赖 echarts 本身，不依赖宿主主题/布局 store。
import { onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import * as echarts from 'echarts'

const props = defineProps({
  options: { type: Object as PropType<Record<string, unknown>>, required: true },
  width: { type: String, default: '100%' },
  height: { type: String, default: '320px' }
})

const host = ref<HTMLDivElement>()
let chart: echarts.ECharts | undefined

function render() {
  if (!host.value) return
  chart ??= echarts.init(host.value)
  chart.setOption(props.options as echarts.EChartsOption, true)
}

function resize() {
  chart?.resize()
}

watch(() => props.options, render, { deep: true })

onMounted(() => {
  render()
  window.addEventListener('resize', resize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', resize)
  chart?.dispose()
  chart = undefined
})
</script>

<template>
  <div ref="host" :style="{ width, height }"></div>
</template>
