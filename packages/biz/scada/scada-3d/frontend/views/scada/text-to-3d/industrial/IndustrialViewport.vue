<script setup lang="ts">
import type { IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { buildIndustrialScene, disposeIndustrialScene } from './compile.mjs'

const props = defineProps<{ document: IndustrialScene; selectedId: string; label: string }>()
const emit = defineEmits<{ select: [id: string]; error: [message: string] }>()
const container = ref<HTMLDivElement>()
let renderer: THREE.WebGLRenderer | undefined
let controls: OrbitControls | undefined
let observer: ResizeObserver | undefined
let content: THREE.Group | undefined
let frame = 0
const world = new THREE.Scene()
world.background = new THREE.Color('#0b1220')
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 20000)
const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
let pointerStart = [0, 0]

// 适应视图：按整厂包围盒设置相机距离，避免只看到局部设备。
function fit() {
    if (!content || !controls) { return }
    const bounds = new THREE.Box3().setFromObject(content)
    if (bounds.isEmpty()) { return }
    const center = bounds.getCenter(new THREE.Vector3())
    const size = Math.max(bounds.getSize(new THREE.Vector3()).length(), 1)
    camera.position.copy(center).add(new THREE.Vector3(0.72, 0.52, 0.8).multiplyScalar(size))
    camera.near = Math.max(size / 20000, 0.02)
    camera.far = Math.max(size * 30, 20000)
    camera.updateProjectionMatrix()
    controls.target.copy(center)
    controls.update()
}

// 选中高亮：设备组内所有标准材质增加自发光；标签精灵不参与。
function highlight() {
    content?.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) { return }
        const owner = ownerId(object)
        object.material.emissive.set(owner === props.selectedId ? '#1b4a6b' : '#000000')
    })
}

// 向上查找最近的设备/管线组标识；命中标签精灵时直接返回其 target。
function ownerId(object: THREE.Object3D): string {
    if (typeof object.userData?.target === 'string') { return object.userData.target }
    let node: THREE.Object3D | null = object
    while (node) {
        const value = (node.userData as { id?: unknown } | undefined)?.id
        if (typeof value === 'string' && value !== 'site-ground' && value !== 'site-grid') { return value }
        node = node.parent
    }
    return ''
}

function rebuild() {
    try {
        const next = buildIndustrialScene(THREE, props.document, { labels: true, ground: true, grid: false, supports: true })
        if (content) { world.remove(content); disposeIndustrialScene(content) }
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
    emit('select', hit ? ownerId(hit.object) : '')
}

// 导出不含标签、网格与选中高亮的纯几何 GLB。
async function exportGlb() {
    const model = buildIndustrialScene(THREE, props.document, { labels: false, grid: false, ground: true, supports: true })
    try {
        const data = await new GLTFExporter().parseAsync(model, { binary: true })
        if (!(data instanceof ArrayBuffer)) { throw new Error('GLB export failed') }
        return data
    } finally { disposeIndustrialScene(model) }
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
        controls.maxPolarAngle = Math.PI / 2 - 0.02
        const sun = new THREE.DirectionalLight('#ffffff', 2.6)
        sun.position.set(40, 70, 30)
        const fill = new THREE.DirectionalLight('#8fc3e8', 0.9)
        fill.position.set(-35, 25, -30)
        world.add(sun, fill, new THREE.HemisphereLight('#cfe8ff', '#2f3b4a', 1.6))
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
    if (content) { world.remove(content); disposeIndustrialScene(content) }
    renderer?.dispose()
    renderer?.forceContextLoss()
})
defineExpose({ fit, exportGlb })
</script>

<template>
    <div ref="container" class="viewport" />
</template>
<style scoped>
.viewport {
    width: 100%;
    height: 100%;
    min-height: 480px;
    overflow: hidden;
    background: #0b1220;
}

.viewport :deep(canvas) {
    display: block;
    touch-action: none;
}
</style>
