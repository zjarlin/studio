import type { IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import { Box3, Mesh, Texture, Vector3, type BufferGeometry, type Group, type Material } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { modelCatalog } from '../../../../graphics/model-library/models.catalog.mjs'
import { disposeIndustrialScene } from './compile.mjs'

export function describeModel(model: Group) {
    const geometries = new Set<BufferGeometry>()
    const materials = new Set<Material>()
    const textures = new Set<Texture>()
    let meshes = 0
    let vertices = 0
    let triangles = 0
    model.traverse(node => {
        if (!(node instanceof Mesh)) return
        const { geometry, material } = node
        meshes++
        geometries.add(geometry)
        const count = geometry.attributes.position?.count ?? 0
        vertices += count
        triangles += (geometry.index?.count ?? count) / 3
        for (const item of Array.isArray(material) ? material : [material]) materials.add(item)
    })
    for (const material of materials) {
        for (const value of Object.values(material)) {
            if (value instanceof Texture) textures.add(value)
        }
    }
    const size = new Box3().setFromObject(model, true).getSize(new Vector3())
    return {
        meshes, triangles: Math.round(triangles), vertices,
        geometries: geometries.size, materials: materials.size, textures: textures.size,
        bounds: size.toArray().map(value => value.toFixed(2)).join(' × '),
        animations: model.animations.map(clip => clip.name).join(', ')
    }
}

export type ModelInfo = ReturnType<typeof describeModel>

export function sceneModels() {
    const cache = new Map<string, Promise<Group>>()
    const loader = new GLTFLoader()

    async function load(id: string) {
        const entry = modelCatalog.find(item => item.id === id)
        if (!entry) { throw new Error(`GLB: ${id}`) }
        const { scene, animations } = await loader.loadAsync(entry.url)
        scene.animations = animations
        const size = new Box3().setFromObject(scene, true).getSize(new Vector3())
        if (!size.toArray().every(value => Number.isFinite(value) && value > 0)) {
            disposeIndustrialScene(scene)
            throw new Error(`GLB: ${id}`)
        }
        return scene
    }

    function dispose(keep?: ReadonlyMap<string, Group>) {
        for (const [id, pending] of cache) {
            if (keep?.has(id)) continue
            cache.delete(id)
            void pending.then(disposeIndustrialScene, () => undefined)
        }
    }

    async function resolve(document: IndustrialScene) {
        const ids = new Set<string>()
        for (const { symbol } of document.equipment) {
            if (symbol?.visual.kind === 'glb') { ids.add(symbol.visual.modelId) }
        }
        const entries = await Promise.all([...ids].map(async id => {
            const pending = cache.get(id) ?? load(id)
            cache.set(id, pending)
            try {
                const model = await pending
                return [id, model] as const
            } catch (error) {
                if (cache.get(id) === pending) cache.delete(id)
                throw error
            }
        }))
        return new Map(entries)
    }

    return { resolve, dispose }
}
