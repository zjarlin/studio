<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'

defineOptions({ name: 'OkmEcharts' })

const props = withDefaults(
  defineProps<{
    /** ECharts 配置；数据源、主题与业务语义都由宿主决定。 */
    option: EChartsOption
    width?: string
    height?: string
    /** 传给 setOption 的 notMerge；默认整份替换，避免旧 series 残留。 */
    notMerge?: boolean
  }>(),
  {
    width: '100%',
    height: '300px',
    notMerge: true
  }
)

const host = ref<HTMLDivElement>()
let chart: echarts.ECharts | undefined
let observer: ResizeObserver | undefined

function render() {
  if (!host.value) return
  chart ??= echarts.init(host.value)
  chart.setOption(props.option, props.notMerge)
}

function resize() {
  chart?.resize()
}

watch(() => props.option, render, { deep: true })

onMounted(() => {
  render()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(resize)
    if (host.value) observer.observe(host.value)
  } else {
    window.addEventListener('resize', resize)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = undefined
  window.removeEventListener('resize', resize)
  chart?.dispose()
  chart = undefined
})

defineExpose({
  getChart: () => chart
})
</script>

<template>
  <div ref="host" class="okm-echarts" :style="{ width, height }"></div>
</template>
