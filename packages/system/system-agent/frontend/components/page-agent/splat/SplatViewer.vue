<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { SplatStats, SplatViewerState } from './splat-control.ts'

const props = withDefaults(defineProps<{ state: SplatViewerState; locale?: string }>(), { locale: 'zh' })
const emit = defineEmits<{
  close: []
  download: []
  loaded: [stats: SplatStats]
  error: [message: string]
}>()

const host = ref<HTMLDivElement>()
const words = {
  zh: {
    close: '关闭',
    download: '下载 PLY',
    rotate: '自动旋转',
    loading: '正在加载高斯溅射…',
    hint: '拖动旋转 · 滚轮缩放 · 右键平移',
    empty: '没有可显示的高斯溅射',
    gaussians: '高斯点',
  },
  en: {
    close: 'Close',
    download: 'Download PLY',
    rotate: 'Auto rotate',
    loading: 'Loading Gaussian splats…',
    hint: 'Drag to orbit · wheel to zoom · right-drag to pan',
    empty: 'No splat loaded',
    gaussians: 'gaussians',
  },
}
const t = ref(words.zh)

let renderer: any
let scene: any
let camera: any
let controls: any
let spark: any
let mesh: any
let frame = 0
let resizeObserver: ResizeObserver | undefined
let disposed = false

function disposeScene() {
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  resizeObserver?.disconnect()
  resizeObserver = undefined
  controls?.dispose?.()
  controls = undefined
  mesh?.dispose?.()
  mesh = undefined
  spark?.dispose?.()
  spark = undefined
  renderer?.dispose?.()
  if (renderer?.domElement?.parentElement) renderer.domElement.parentElement.removeChild(renderer.domElement)
  renderer = undefined
  scene = undefined
  camera = undefined
}

/** 读取当前渲染画面的 PNG 快照；渲染器开了 preserveDrawingBuffer，可直接取 canvas。 */
function captureSnapshot(): string | null {
  try {
    return renderer?.domElement?.toDataURL?.('image/png') ?? null
  } catch {
    return null
  }
}

function fitCamera(box: any, THREE: any) {
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const radius = Math.max(size.x, size.y, size.z, 0.001)
  camera.position.set(center.x, center.y + radius * 0.08, center.z + radius * 1.55)
  camera.near = Math.max(0.001, radius / 500)
  camera.far = radius * 200
  camera.updateProjectionMatrix()
  controls.target.copy(center)
  controls.update()
  return { size, center }
}

async function initialize() {
  const source = props.state.source
  if (!source || !host.value) return
  disposeScene()
  disposed = false
  const container = host.value
  container.innerHTML = ''

  try {
    const [THREE, sparkModule, orbitModule] = await Promise.all([
      import('three'),
      import('@sparkjsdev/spark'),
      import('three/addons/controls/OrbitControls.js'),
    ])
    if (disposed) return
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(container.clientWidth || 1, container.clientHeight || 1)
    renderer.setClearColor(0x0b1118, 1)
    container.appendChild(renderer.domElement)

    scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0b1118)
    camera = new THREE.PerspectiveCamera(52, (container.clientWidth || 1) / (container.clientHeight || 1), 0.001, 10000)
    controls = new orbitModule.OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.rotateSpeed = 0.8
    spark = new sparkModule.SparkRenderer({ renderer })
    scene.add(spark)

    const options: Record<string, unknown> = {
      onProgress: (event: ProgressEvent) => {
        if (!props.state.loading || !event.total) return
        const percent = Math.round((event.loaded / event.total) * 100)
        if (percent > 0 && percent < 100) props.state.status = `${t.value.loading} ${percent}%`
      },
    }
    if (source.kind === 'bytes' && source.bytes) {
      options.fileBytes = source.bytes
      options.fileType = source.fileType
    } else if (source.url) {
      options.url = source.url
    } else {
      throw new Error(t.value.empty)
    }
    mesh = new sparkModule.SplatMesh(options)
    await mesh.initialized
    if (disposed) return
    scene.add(mesh)
    const box = mesh.getBoundingBox()
    const fitted = fitCamera(box, THREE)
    const count = mesh.packedSplats?.numSplats ?? mesh.splats?.getNumSplats?.() ?? 0
    const stats: SplatStats = {
      count,
      size: fitted.size.toArray() as [number, number, number],
      center: fitted.center.toArray() as [number, number, number],
    }
    emit('loaded', stats)

    resizeObserver = new ResizeObserver(() => {
      const width = container.clientWidth || 1
      const height = container.clientHeight || 1
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    })
    resizeObserver.observe(container)

    const animate = () => {
      if (disposed) return
      controls.update()
      if (props.state.autoRotate && mesh) mesh.rotation.y += 0.0025
      renderer.render(scene, camera)
      frame = requestAnimationFrame(animate)
    }
    animate()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    emit('error', message)
  }
}

watch(
  () => [props.state.open, props.state.source] as const,
  async ([open]) => {
    if (!open) {
      disposed = true
      disposeScene()
      return
    }
    t.value = props.locale === 'en' ? words.en : words.zh
    await nextTick()
    await initialize()
  },
  { immediate: true },
)

watch(
  () => props.locale,
  (locale) => { t.value = locale === 'en' ? words.en : words.zh },
)

onBeforeUnmount(() => {
  disposed = true
  disposeScene()
})

defineExpose({ captureSnapshot })
</script>

<template>
  <div v-if="state.open" class="page-agent-splat" role="dialog" aria-modal="true" :aria-label="state.title">
    <header class="page-agent-splat-head">
      <div class="page-agent-splat-title">
        <strong>{{ state.title }}</strong>
        <small v-if="state.stats">{{ state.stats.count.toLocaleString() }} {{ t.gaussians }}</small>
      </div>
      <div class="page-agent-splat-actions">
        <button type="button" :class="{ 'is-active': state.autoRotate }" @click="state.autoRotate = !state.autoRotate">
          {{ t.rotate }}
        </button>
        <button type="button" @click="$emit('download')">{{ t.download }}</button>
        <button type="button" @click="$emit('close')">{{ t.close }}</button>
      </div>
    </header>
    <div ref="host" class="page-agent-splat-canvas"></div>
    <div v-if="state.loading" class="page-agent-splat-status">{{ state.status || t.loading }}</div>
    <div v-if="state.error" class="page-agent-splat-status is-error">{{ state.error }}</div>
    <div class="page-agent-splat-hint">{{ t.hint }}</div>
  </div>
</template>

<style scoped>
.page-agent-splat {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  background: #0b1118;
  color: #e8eef5;
}
.page-agent-splat-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(10, 16, 24, 0.9);
}
.page-agent-splat-title {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}
.page-agent-splat-title strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 600;
}
.page-agent-splat-title small {
  color: #8aa0b4;
  font-size: 11px;
  letter-spacing: 0.04em;
}
.page-agent-splat-actions {
  display: flex;
  gap: 8px;
}
.page-agent-splat-actions button {
  padding: 6px 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}
.page-agent-splat-actions button:hover,
.page-agent-splat-actions button.is-active {
  border-color: #6fb3ff;
  color: #9fd0ff;
}
.page-agent-splat-canvas {
  position: relative;
  flex: 1;
  min-height: 0;
}
.page-agent-splat-canvas :deep(canvas) {
  display: block;
  width: 100% !important;
  height: 100% !important;
}
.page-agent-splat-status {
  position: absolute;
  left: 50%;
  bottom: 52px;
  transform: translateX(-50%);
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(10, 16, 24, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: #c8d6e5;
  font-size: 12px;
}
.page-agent-splat-status.is-error {
  color: #ffb4b4;
  border-color: rgba(255, 120, 120, 0.4);
}
.page-agent-splat-hint {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  color: #6f8397;
  font-size: 11px;
  letter-spacing: 0.04em;
  pointer-events: none;
}
</style>
