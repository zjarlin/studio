<script setup lang="ts">
/**
 * Three.js 版 Vue 图元：一个带水面、泵与叶轮动画的简化水处理罐体。
 *
 * 这个组件只负责把 Three.js 画到自己的 `<canvas>` 上；它在画布上的定位、
 * 选择、拖拽仍由宿主决定。`ComponentLayer` 会把它按节点几何叠在 Leafer 画布上，
 * `previewComponent: true` 让设计态也能看到真实三维效果。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SymbolNodeView } from '@zjarlin/canvas-kernel/plugin/types'
import { createThreeTankScene, type ThreeTankScene } from './scene.ts'

const props = withDefaults(
  defineProps<{
    node: SymbolNodeView
    config: Record<string, unknown>
    editing?: boolean
  }>(),
  { editing: false }
)

const host = ref<HTMLDivElement>()
let scene: ThreeTankScene | undefined
let observer: ResizeObserver | undefined
let frame = 0

function speedOf(value: unknown) {
  const speed = Number(value ?? 1)
  return Number.isFinite(speed) ? Math.max(0, speed) : 1
}

function stop() {
  cancelAnimationFrame(frame)
  frame = 0
}

function start() {
  stop()
  const draw = (now: number) => {
    if (!scene) return
    scene.render(now)
    frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)
}

function fit() {
  if (!scene || !host.value) return
  const width = Math.max(1, host.value.clientWidth)
  const height = Math.max(1, host.value.clientHeight)
  scene.resize(width, height)
}

onMounted(() => {
  if (!host.value) return
  scene = createThreeTankScene({
    width: host.value.clientWidth || 260,
    height: host.value.clientHeight || 200,
    speed: speedOf(props.config.speed)
  })
  host.value.appendChild(scene.canvas)
  observer = new ResizeObserver(fit)
  observer.observe(host.value)
  start()
})

watch(
  () => props.config.speed,
  (value) => scene?.setSpeed(speedOf(value))
)

onBeforeUnmount(() => {
  stop()
  observer?.disconnect()
  observer = undefined
  scene?.dispose()
  scene = undefined
})
</script>

<template>
  <div
    ref="host"
    class="three-tank"
    role="img"
    :aria-label="node.label || 'Three.js 水处理罐体图元'"
    :data-three-tank-node="node.id"
  />
</template>

<style scoped>
.three-tank {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.three-tank :deep(canvas) {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
