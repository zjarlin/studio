<script setup lang="ts">
import { portWorldPosition, type IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { buildIndustrialScene, disposeIndustrialScene } from './compile.mjs'
import { frameScene, placeLabels } from './view-layout'
import { describeModel, sceneModels, type ModelInfo } from './scene-models'
import type { PortRef, TransformMode } from './types.ts'

const props = withDefaults(defineProps<{
    document: IndustrialScene
    selectedId: string
    label: string
    transformMode?: TransformMode
    showPorts?: boolean
    connectFrom?: PortRef | null
    grid?: boolean
    labels?: boolean
    isolated?: boolean
}>(), {
    transformMode: 'none',
    showPorts: false,
    connectFrom: null,
    grid: false,
    labels: true
})
const emit = defineEmits<{
    select: [id: string]
    error: [message: string]
    transform: [payload: { id: string; position: [number, number, number]; rotation: number }]
    port: [payload: PortRef]
    ready: [renderer: THREE.WebGLRenderer]
    built: [document: IndustrialScene, info?: ModelInfo]
}>()
const container = ref<HTMLDivElement>()
const transformAttached = ref(false)
const activeTransformMode = ref<TransformMode>('none')
const portCount = ref(0)
let renderer: THREE.WebGLRenderer | undefined
let controls: OrbitControls | undefined
let transform: TransformControls | undefined
let dragOrigin: { x: number; y: number; z: number; rotation: number } | undefined
let observer: ResizeObserver | undefined
let content: THREE.Group | undefined
let ports: THREE.Group | undefined
let frame = 0
let autoFit = true
let labelsDirty = true
let labels: THREE.Sprite[] = []
let rotors: THREE.Object3D[] = []
let generation = 0
const models = sceneModels()
const world = new THREE.Scene()
const sun = new THREE.DirectionalLight('#fff6e5', 2.45)
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20000)
const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
let pointerStart = [0, 0]

function fit() {
    if (!content || !controls || !container.value?.clientHeight) { return }
    autoFit = true
    controls.enableDamping = false
    controls.update()
    controls.target.copy(frameScene(content, camera, container.value.clientHeight))
    controls.update()
    controls.enableDamping = true
    labelsDirty = true
}

function resize() {
    if (!container.value || !renderer) { return }
    const { clientWidth: width, clientHeight: height } = container.value
    if (!width || !height) { return }
    renderer.setSize(width, height, false)
    const orientationChanged = (camera.aspect >= 1) !== (width >= height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    labelsDirty = true
    if (autoFit || orientationChanged) { fit() }
}

function zoom(inward: boolean) {
    if (!controls) { return }
    autoFit = false
    if (inward) { controls.dollyIn(0.8) }
    else { controls.dollyOut(0.8) }
}

function syncOverlays() {
    const grid = content?.getObjectByName('site-grid')
    if (grid) { grid.visible = props.grid }
    for (const label of labels) { label.visible = props.labels }
    labelsDirty = true
}

// 选中高亮：设备组内所有标准材质增加自发光；标签精灵不参与。
function highlight() {
    labelsDirty = true
    content?.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) { return }
        const owner = ownerId(object)
        object.material.emissive.set(owner && owner === props.selectedId ? '#105a84' : '#000000')
    })
}

// 只有设备组能挂变换手柄；管线和标签不参与移动/旋转。
function selectedEquipment(): THREE.Group | undefined {
    const node = content?.children.find((child) => child.userData?.id === props.selectedId && typeof child.userData?.type === 'string')
    return node instanceof THREE.Group ? node : undefined
}

function syncTransform() {
    if (!transform) { return }
    const target = props.transformMode === 'none' ? undefined : selectedEquipment()
    transformAttached.value = Boolean(target)
    activeTransformMode.value = target ? props.transformMode : 'none'
    if (!target) { transform.detach(); return }
    transform.setMode(props.transformMode === 'rotate' ? 'rotate' : 'translate')
    // DSL 的 rotation 只有绕 Y 轴一个分量；旋转模式隐藏 X/Z 环，避免用户转了不保存。
    transform.showX = props.transformMode !== 'rotate'
    transform.showY = true
    transform.showZ = props.transformMode !== 'rotate'
    transform.attach(target)
}

function emitTransform() {
    const object = transform?.object
    const id = object?.userData?.id
    if (!(object instanceof THREE.Object3D) || typeof id !== 'string') { return }
    const round = (value: number) => Math.round(value * 10) / 10
    const degrees = THREE.MathUtils.radToDeg(object.rotation.y)
    const rotation = ((Math.round(degrees) + 180) % 360 + 360) % 360 - 180
    emit('transform', {
        id,
        position: [round(object.position.x), round(object.position.y), round(object.position.z)],
        rotation
    })
}

// 端口只在选中设备时显示，避免大场景为几百个端口付绘制成本。
function disposePorts() {
    if (!ports) { return }
    world.remove(ports)
    ports.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) { return }
        object.geometry.dispose()
        const material = object.material
        const materials = Array.isArray(material) ? material : [material]
        for (const item of materials) { item.dispose() }
    })
    ports = undefined
}

function rebuildPorts() {
    disposePorts()
    portCount.value = 0
    if (!props.showPorts) { return }
    const equipment = props.document.equipment.find((item) => item.id === props.selectedId)
    if (!equipment) { return }
    const group = new THREE.Group()
    group.name = 'editor-ports'
    const radius = Math.max(0.12, Math.max(...equipment.size) * 0.018)
    for (const port of equipment.ports) {
        const medium = props.document.media.find((item) => item.id === port.medium)
        const active = props.connectFrom?.equipment === equipment.id && props.connectFrom.port === port.id
        const color = active ? '#f8fafc' : medium?.color ?? '#7fb2d0'
        const marker = new THREE.Mesh(
            new THREE.SphereGeometry(radius, 12, 8),
            new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: active ? 1 : 0.92 })
        )
        marker.position.fromArray(portWorldPosition(equipment, port.id))
        marker.renderOrder = 20
        marker.userData = { portEquipment: equipment.id, portId: port.id }
        group.add(marker)
    }
    ports = group
    world.add(group)
    portCount.value = group.children.length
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

async function rebuild() {
    const current = ++generation
    const document = props.document
    try {
        const hasModels = document.equipment.some(item => item.symbol?.visual?.kind === 'glb')
        const loaded = hasModels ? await models.resolve(document) : undefined
        if (current !== generation) { return }
        const next = buildIndustrialScene(THREE, document, {
            labels: !props.isolated, ground: !props.isolated, grid: !props.isolated, models: loaded
        })
        if (content) { transform?.detach(); world.remove(content); disposeIndustrialScene(content) }
        content = next
        world.add(next)
        labels = next.children.filter((child): child is THREE.Sprite => child instanceof THREE.Sprite)
        rotors = []
        next.traverse(node => { if (node.userData.spinning) { rotors.push(node) } })
        const extent = new THREE.Box3().setFromObject(next).getSize(new THREE.Vector3()).length()
        const radius = extent * 0.62
        sun.position.set(-0.48, 1, 0.47).multiplyScalar(extent)
        const shadow = sun.shadow.camera
        Object.assign(shadow, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.01, far: extent * 3 })
        shadow.updateProjectionMatrix()
        sun.shadow.normalBias = extent * 0.0006
        sun.shadow.needsUpdate = true
        syncOverlays()
        highlight()
        syncTransform()
        rebuildPorts()
        if (props.isolated || (hasModels && autoFit)) { fit() }
        if (props.isolated) models.dispose(loaded)
        const preview = props.isolated ? loaded?.values().next().value : undefined
        emit('built', document, preview && describeModel(preview))
    } catch (error) {
        if (current === generation) { emit('error', String(error)) }
    }
}

function thumbnail() {
    if (!renderer || !content) { throw new Error('WebGL') }
    renderer.render(world, camera)
    const image = document.createElement('canvas')
    image.width = image.height = 160
    const context = image.getContext('2d')!
    const canvas = renderer.domElement
    const scale = 160 / Math.max(canvas.width, canvas.height)
    const width = canvas.width * scale
    const height = canvas.height * scale
    context.drawImage(canvas, (160 - width) / 2, (160 - height) / 2, width, height)
    return image.toDataURL('image/png')
}

function pick(event: PointerEvent) {
    if (!renderer || !content || Math.hypot(event.clientX - pointerStart[0], event.clientY - pointerStart[1]) > 4) { return }
    const rect = renderer.domElement.getBoundingClientRect()
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1)
    raycaster.setFromCamera(pointer, camera)
    if (props.showPorts && ports) {
        const portHit = raycaster.intersectObject(ports, true)[0]
        const data = portHit?.object.userData
        if (typeof data?.portEquipment === 'string' && typeof data?.portId === 'string') {
            emit('port', { equipment: data.portEquipment, port: data.portId })
            return
        }
    }
    const hits = raycaster.intersectObject(content, true).filter(result => result.object.visible)
    const hit = hits.find(result => result.object instanceof THREE.Sprite) ?? hits[0]
    emit('select', hit ? ownerId(hit.object) : '')
}

// 导出不含标签、网格与选中高亮的纯几何 GLB。
async function exportGlb() {
    const document = props.document
    const loaded = await models.resolve(document)
    const model = buildIndustrialScene(THREE, document, { labels: false, grid: false, ground: true, supports: true, models: loaded })
    try {
        const data = await new GLTFExporter().parseAsync(model, { binary: true })
        if (!(data instanceof ArrayBuffer)) { throw new Error('GLB export failed') }
        return data
    } finally { disposeIndustrialScene(model) }
}

watch(() => props.document, rebuild, { deep: true })
watch([() => props.grid, () => props.labels], syncOverlays)
watch(() => props.selectedId, () => { highlight(); syncTransform(); rebuildPorts() })
watch(() => props.transformMode, syncTransform)
watch(() => props.showPorts, rebuildPorts)
watch(() => props.connectFrom, rebuildPorts, { deep: true })
onMounted(() => {
    try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
        emit('ready', renderer)
        renderer.shadowMap.enabled = true
        renderer.shadowMap.type = THREE.PCFShadowMap
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
        renderer.domElement.setAttribute('aria-label', props.label)
        renderer.domElement.setAttribute('role', 'img')
        container.value!.appendChild(renderer.domElement)
        controls = new OrbitControls(camera, renderer.domElement)
        controls.enableDamping = true
        controls.addEventListener('start', () => { autoFit = false })
        controls.addEventListener('change', () => { labelsDirty = true })
        controls.maxPolarAngle = Math.PI / 2 - 0.02
        transform = new TransformControls(camera, renderer.domElement)
        transform.setTranslationSnap(0.5)
        transform.setRotationSnap(THREE.MathUtils.degToRad(5))
        transform.setSize(0.85)
        transform.addEventListener('objectChange', () => {
            sun.shadow.needsUpdate = true
            const object = transform?.object
            const label = labels.find(item => item.userData.target === props.selectedId)
            if (!object || !label) { return }
            label.position.copy(object.position)
            label.position.y = new THREE.Box3().setFromObject(object).max.y
            labelsDirty = true
        })
        transform.addEventListener('dragging-changed', (event) => {
            const dragging = Boolean(event.value)
            if (controls) { controls.enabled = !dragging }
            const object = transform?.object
            if (dragging && object) {
                dragOrigin = { x: object.position.x, y: object.position.y, z: object.position.z, rotation: object.rotation.y }
            } else if (!dragging) {
                const changed = Boolean(object && dragOrigin && (
                    Math.abs(object.position.x - dragOrigin.x) > 1e-4 ||
                    Math.abs(object.position.y - dragOrigin.y) > 1e-4 ||
                    Math.abs(object.position.z - dragOrigin.z) > 1e-4 ||
                    Math.abs(object.rotation.y - dragOrigin.rotation) > 1e-5
                ))
                dragOrigin = undefined
                if (changed) { emitTransform() }
            }
        })
        world.add(transform.getHelper())
        sun.castShadow = true
        sun.shadow.mapSize.set(1024, 1024)
        sun.shadow.radius = 3
        sun.shadow.bias = -0.00025
        sun.shadow.autoUpdate = false
        const fill = new THREE.DirectionalLight('#d0eaff', 1.25)
        fill.position.set(2, 1.8, -3)
        world.add(sun, fill, new THREE.HemisphereLight('#edf6ff', '#a9bac3', 1.45))
        renderer.domElement.addEventListener('pointerdown', (event) => { pointerStart = [event.clientX, event.clientY] })
        renderer.domElement.addEventListener('pointerup', pick)
        renderer.domElement.addEventListener('webglcontextlost', (event) => { event.preventDefault(); emit('error', 'WebGL context lost') })
        observer = new ResizeObserver(resize)
        observer.observe(container.value!)
        rebuild()
        resize()
        const draw = () => {
            frame = requestAnimationFrame(draw)
            controls?.update()
            for (const rotor of rotors) { rotor.rotation.y = performance.now() * 0.004 }
            if (labelsDirty && props.labels && container.value?.clientHeight) {
                camera.updateMatrixWorld()
                placeLabels(labels, camera, container.value.clientWidth, container.value.clientHeight, props.selectedId)
                labelsDirty = false
            }
            renderer?.render(world, camera)
        }
        draw()
    } catch (error) { emit('error', String(error)) }
})
onBeforeUnmount(() => {
    generation++
    models.dispose()
    cancelAnimationFrame(frame)
    observer?.disconnect()
    transform?.detach()
    transform?.dispose()
    transformAttached.value = false
    activeTransformMode.value = 'none'
    controls?.dispose()
    disposePorts()
    sun.shadow.dispose()
    if (content) { world.remove(content); disposeIndustrialScene(content) }
    renderer?.dispose()
    renderer?.forceContextLoss()
})
defineExpose({ fit, zoom, thumbnail, exportGlb, refresh: rebuild })
</script>

<template>
    <div ref="container" class="viewport relative w-full h-full min-h-0 overflow-hidden bg-surface-page [background-image:radial-gradient(circle,color-mix(in_srgb,var(--el-text-color-secondary)_34%,transparent)_0.7px,transparent_0.9px)] [background-size:18px_18px] [&>canvas]:block [&>canvas]:w-full [&>canvas]:h-full [&>canvas]:touch-none"
        :data-transform-attached="transformAttached ? 'true' : 'false'"
        :data-transform-mode="activeTransformMode" :data-port-count="portCount" />
</template>
