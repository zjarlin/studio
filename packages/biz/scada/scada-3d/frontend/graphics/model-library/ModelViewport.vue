<script setup lang="ts">
/**
 * 单个 GLB 模型的只读视口。
 *
 * 与 `text-to-3d` 的两个视口的关系：它们显示的是**参数化编译出的场景**（由 DSL 生成
 * Three 几何），这里的输入是**一份外部 GLB 字节**。因此不复用 `buildScene`：那条链路
 * 显式接收 Three 并拼几何，压根不认识 glTF；混在一起会让「编译」与「加载」两种失败
 * 长得一样。共用的只有相机/光照/释放这一层「视口习惯」。
 *
 * 生命周期按「加载一次 → 换模型先释放旧几何」组织：单个素材只有几百 KB，但工坊会在
 * 几十次点击间来回切换，泄漏的 geometry/texture 会很快撑爆 WebGL 上下文
 * （浏览器最多 16 个，丢一个整块画布就变黑）。
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ModelInfo } from './types.ts'

const props = defineProps<{
  /** 模型资源 URL；为空时只渲染空场景（保持上下文不重建）。 */
  url?: string
  /** 无障碍标签；工坊按当前模型名传进来。 */
  label?: string
}>()
const emit = defineEmits<{ error: [message: string]; loaded: [info: ModelInfo] }>()

const container = ref<HTMLDivElement>()
const loading = ref(false)
const failure = ref('')

let renderer: THREE.WebGLRenderer | undefined
let controls: OrbitControls | undefined
let observer: ResizeObserver | undefined
let frame = 0
let loadToken = 0
let model: THREE.Object3D | undefined
const loader = new GLTFLoader()
const world = new THREE.Scene()
world.background = new THREE.Color('#0f1b28')
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 5000)

/** 相机对准包围盒：素材长边归一化 2.0，所以默认距离可以直接按包围盒算。 */
function fit() {
  if (!controls) return
  const bounds = new THREE.Box3()
  if (model) bounds.setFromObject(model)
  if (bounds.isEmpty()) {
    camera.position.set(2.6, 2.1, 3.2)
    camera.near = 0.01
    camera.far = 5000
    camera.updateProjectionMatrix()
    controls.target.set(0, 0, 0)
    controls.update()
    return
  }
  const center = bounds.getCenter(new THREE.Vector3())
  const size = Math.max(bounds.getSize(new THREE.Vector3()).length(), 0.001)
  camera.position.copy(center).add(new THREE.Vector3(0.78, 0.56, 1).multiplyScalar(size))
  camera.near = Math.max(size / 2000, 0.001)
  camera.far = Math.max(size * 40, 100)
  camera.updateProjectionMatrix()
  controls.target.copy(center)
  controls.update()
}

/** 释放一棵模型树：几何、材质、贴图都要显式 dispose，否则上下文会累积。 */
function disposeModel(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>()
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    mesh.geometry?.dispose?.()
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const material of materials) {
      for (const value of Object.values(material as unknown as Record<string, unknown>)) {
        if (value instanceof THREE.Texture) textures.add(value)
      }
      material.dispose?.()
    }
  })
  for (const texture of textures) texture.dispose()
}

function summarize(root: THREE.Object3D, animations: readonly THREE.AnimationClip[]): ModelInfo {
  let meshes = 0
  let triangles = 0
  let vertices = 0
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    meshes += 1
    const geometry = object.geometry
    if (geometry) {
      geometries.add(geometry)
      vertices += geometry.attributes.position?.count ?? 0
      if (geometry.index) triangles += geometry.index.count / 3
      else triangles += (geometry.attributes.position?.count ?? 0) / 3
    }
    const list = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of list) {
      if (!material) continue
      materials.add(material)
      for (const value of Object.values(material as unknown as Record<string, unknown>)) {
        if (value instanceof THREE.Texture) textures.add(value)
      }
    }
  })
  const bounds = new THREE.Box3().setFromObject(root)
  const size = bounds.isEmpty() ? new THREE.Vector3() : bounds.getSize(new THREE.Vector3())
  return {
    meshes,
    geometries: geometries.size,
    materials: materials.size,
    textures: textures.size,
    triangles: Math.round(triangles),
    vertices,
    size: [size.x, size.y, size.z],
    animations: animations.map((clip) => clip.name)
  }
}

async function load(url: string) {
  const token = ++loadToken
  failure.value = ''
  if (model) {
    world.remove(model)
    disposeModel(model)
    model = undefined
  }
  if (!url) {
    fit()
    return
  }
  loading.value = true
  try {
    const gltf = await loader.loadAsync(url)
    // 用户在加载期间又点了别的模型：丢弃这次结果，否则会盖掉新的那个。
    if (token !== loadToken) {
      disposeModel(gltf.scene)
      return
    }
    model = gltf.scene
    world.add(model)
    fit()
    emit('loaded', summarize(model, gltf.animations))
  } catch (cause) {
    if (token !== loadToken) return
    failure.value = cause instanceof Error ? cause.message : String(cause)
    emit('error', failure.value)
  } finally {
    if (token === loadToken) loading.value = false
  }
}

watch(
  () => props.url,
  (url) => void load(url ?? '')
)

onMounted(() => {
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.domElement.setAttribute('aria-label', props.label ?? '3D model preview')
    renderer.domElement.setAttribute('role', 'img')
    container.value!.appendChild(renderer.domElement)
    controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    const key = new THREE.DirectionalLight('#ffffff', 2.6)
    key.position.set(6, 10, 7)
    const fill = new THREE.DirectionalLight('#8fc3e8', 1)
    fill.position.set(-6, 4, -5)
    world.add(key, fill, new THREE.HemisphereLight('#cfe8ff', '#2f3b4a', 1.4))
    // 素材规范是「底面贴地、长边 2.0」，所以网格尺寸固定，不按模型自适应。
    world.add(new THREE.GridHelper(8, 16, '#33506f', '#22354b'))
    renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault()
      emit('error', 'WebGL context lost')
    })
    observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = container.value!
      renderer!.setSize(width, height)
      camera.aspect = width / Math.max(height, 1)
      camera.updateProjectionMatrix()
    })
    observer.observe(container.value!)
    fit()
    const draw = () => {
      frame = requestAnimationFrame(draw)
      controls?.update()
      renderer?.render(world, camera)
    }
    draw()
    void load(props.url ?? '')
  } catch (error) {
    failure.value = String(error)
    emit('error', failure.value)
  }
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  controls?.dispose()
  if (model) {
    world.remove(model)
    disposeModel(model)
    model = undefined
  }
  renderer?.dispose()
  renderer?.forceContextLoss()
})

defineExpose({ fit })
</script>

<template>
  <div ref="container" class="model-viewport">
    <div v-if="loading" class="model-viewport__badge">载入中…</div>
    <p v-else-if="failure" class="model-viewport__error">{{ failure }}</p>
  </div>
</template>

<style scoped>
.model-viewport {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 360px;
  overflow: hidden;
  background: #0f1b28;
}

.model-viewport :deep(canvas) {
  display: block;
  touch-action: none;
}

.model-viewport__badge {
  position: absolute;
  top: 10px;
  left: 10px;
  padding: 3px 8px;
  border-radius: 4px;
  background: rgb(15 27 40 / 78%);
  color: #9fb6cd;
  font-size: 12px;
  pointer-events: none;
}

.model-viewport__error {
  position: absolute;
  inset: auto 12px 12px;
  margin: 0;
  padding: 8px 10px;
  border-radius: 4px;
  background: rgb(120 30 30 / 82%);
  color: #ffd9d9;
  font-size: 12px;
}
</style>
