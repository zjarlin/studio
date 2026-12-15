import { emptyIndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import * as THREE from 'three'
import { addEquipment, EQUIPMENT_PALETTE } from './authoring.mjs'
import { buildIndustrialScene, disposeIndustrialScene } from './compile.mjs'

const columns = 4
const rows = Math.ceil(EQUIPMENT_PALETTE.length / columns)
let atlas = ''

export function palettePreview(renderer: THREE.WebGLRenderer) {
    if (atlas) { return atlas }
    const stage = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(0, columns, rows, 0, 0.01, 10)
    camera.position.z = 5
    const light = new THREE.DirectionalLight('#fff9ec', 2.8)
    light.position.set(-3, 6, 2)
    stage.add(light, new THREE.HemisphereLight('#f2faff', '#a1b7c6', 1.6))
    const size = renderer.getSize(new THREE.Vector2())
    try {
        EQUIPMENT_PALETTE.forEach((item, index) => {
            const { scene } = addEquipment(emptyIndustrialScene(), item.type)
            const model = buildIndustrialScene(THREE, scene, { labels: false, grid: false, ground: false })
            stage.add(model)
            model.rotation.set(0.48, 0.64, 0)
            const bounds = new THREE.Box3().setFromObject(model, true)
            const extent = bounds.getSize(new THREE.Vector3())
            const scale = 0.93 / Math.max(extent.x, extent.y)
            model.scale.setScalar(scale)
            model.position.set(index % columns + 0.5, rows - Math.floor(index / columns) - 0.5, 0)
            model.position.addScaledVector(bounds.getCenter(new THREE.Vector3()), -scale)
        })
        renderer.setSize(columns * 112, rows * 112, false)
        renderer.render(stage, camera)
        atlas = renderer.domElement.toDataURL()
        return atlas
    } finally {
        disposeIndustrialScene(stage)
        renderer.setSize(size.x, size.y, false)
    }
}

export function previewTile(index: number) {
    return {
        backgroundSize: `${columns * 100}% ${rows * 100}%`,
        backgroundPosition: `${index % columns * 100 / (columns - 1)}% ${Math.floor(index / columns) * 100 / Math.max(rows - 1, 1)}%`
    }
}
