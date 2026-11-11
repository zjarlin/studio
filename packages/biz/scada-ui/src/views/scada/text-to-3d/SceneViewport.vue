<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { buildScene, disposeScene } from './geometry.mjs'
import type { SceneDocument } from './protocol.mjs'

const props = defineProps<{ document: SceneDocument; selectedId: string; label: string }>()
const emit = defineEmits<{ select: [id: string]; error: [message: string] }>()
const container = ref<HTMLDivElement>()
let renderer: THREE.WebGLRenderer | undefined
let controls: OrbitControls | undefined
let observer: ResizeObserver | undefined
let content: THREE.Group | undefined
let frame = 0
const world = new THREE.Scene()
world.background = new THREE.Color('#101b2e')
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 10000)
const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
let pointerStart = [0, 0]

function fit() {
  if (!content || !controls) { return }
  const bounds = new THREE.Box3().setFromObject(content)
  const center = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3())
  const size = bounds.isEmpty() ? 10 : Math.max(bounds.getSize(new THREE.Vector3()).length(), 1)
  camera.position.copy(center).add(new THREE.Vector3(0.85, 0.65, 1).multiplyScalar(size))
  camera.near = Math.max(size / 10000, 0.01)
  camera.far = Math.max(size * 20, 10000)
  camera.updateProjectionMatrix()
  controls.target.copy(center)
  controls.update()
}

function highlight() {
  content?.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
      object.material.emissive.set(object.parent?.name === props.selectedId ? '#193950' : '#000000')
    }
  })
}

function rebuild() {
  try {
    const next = buildScene(THREE, props.document)
    if (content) { world.remove(content); disposeScene(content) }
    content = next
    world.add(next)
    highlight()
  } catch (error) { emit('error', String(error)) }
}

function pick(event: PointerEvent) {
  if (!renderer || !content || Math.hypot(event.clientX - pointerStart[0], event.clientY - pointerStart[1]) > 4) { return }
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1)
  raycaster.setFromCamera(pointer, camera)
  const hit = raycaster.intersectObject(content, true)[0]
  emit('select', hit?.object.parent?.name || '')
}

async function exportGlb() {
  // 导出重新构建的场景，不带网格、灯光和选择高亮。
  const model = buildScene(THREE, props.document)
  try {
    const data = await new GLTFExporter().parseAsync(model, { binary: true })
    if (!(data instanceof ArrayBuffer)) { throw new Error('GLB export failed') }
    return data
  } finally { disposeScene(model) }
}

watch(() => props.document, rebuild, { deep: true })
watch(() => props.selectedId, highlight)
onMounted(() => {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.domElement.setAttribute('aria-label', props.label)
    renderer.domElement.setAttribute('role', 'img')
    container.value!.appendChild(renderer.domElement)
    controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    const light = new THREE.DirectionalLight('#ffffff', 3)
    light.position.set(10, 20, 15)
    world.add(light, new THREE.HemisphereLight('#cce8ff', '#64748b', 2.5), new THREE.GridHelper(100, 100, '#334f70', '#20314a'))
    renderer.domElement.addEventListener('pointerdown', (event) => { pointerStart = [event.clientX, event.clientY] })
    renderer.domElement.addEventListener('pointerup', pick)
    renderer.domElement.addEventListener('webglcontextlost', (event) => { event.preventDefault(); emit('error', 'WebGL context lost') })
    observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = container.value!
      renderer!.setSize(width, height)
      camera.aspect = width / Math.max(height, 1)
      camera.updateProjectionMatrix()
    })
    observer.observe(container.value!)
    rebuild()
    fit()
    const draw = () => {
      frame = requestAnimationFrame(draw)
      controls?.update()
      renderer?.render(world, camera)
    }
    draw()
  } catch (error) { emit('error', String(error)) }
})
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  controls?.dispose()
  disposeScene(world)
  renderer?.dispose()
  renderer?.forceContextLoss()
})
defineExpose({ fit, exportGlb })
</script>

<template><div ref="container" class="viewport" /></template>
<style scoped>
.viewport { width: 100%; height: 100%; min-height: 440px; overflow: hidden; background: #101b2e; }
.viewport :deep(canvas) { display: block; touch-action: none; }
</style>
