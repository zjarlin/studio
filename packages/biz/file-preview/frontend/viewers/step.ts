/**
 * STEP / IGES / BREP：OpenCascade 在浏览器内把工程曲面离散成三角网格。
 *
 * WASM 用 Vite 的 `?url` 定位（build 后带哈希、dev 期走 `/@fs`），不依赖
 * 「构建脚本把 .wasm 复制到入口同级」。旧插件就是这么复制的，插件挂到别的
 * 子路径下时容易 404。
 *
 * 引擎实例只建一次（初始化要下载 ~10 MB WASM 并编译）。失败时清空缓存，
 * 让下一次打开能重试。
 */
import * as THREE from 'three'

interface OcctMesh {
  attributes: {
    position: { array: Float32Array | number[] }
    normal?: { array: Float32Array | number[] }
  }
  index: { array: Uint32Array | number[] }
  color?: number[]
  name?: string
}

interface OcctEngine {
  ReadStepFile(bytes: Uint8Array, options: Record<string, unknown>): OcctResult
  ReadIgesFile(bytes: Uint8Array, options: Record<string, unknown>): OcctResult
  ReadBrepFile(bytes: Uint8Array, options: Record<string, unknown>): OcctResult
}

interface OcctResult {
  success: boolean
  meshes?: OcctMesh[]
}

let enginePromise: Promise<OcctEngine> | undefined

async function loadEngine(): Promise<OcctEngine> {
  if (enginePromise === undefined) {
    enginePromise = (async () => {
      const [{ default: occtimportjs }, { default: wasmUrl }] = await Promise.all([
        import('occt-import-js') as unknown as Promise<{ default: (options: { locateFile: () => string }) => Promise<OcctEngine> }>,
        import('occt-import-js/dist/occt-import-js.wasm?url') as unknown as Promise<{ default: string }>,
      ])
      return occtimportjs({ locateFile: () => wasmUrl })
    })().catch((error: unknown) => {
      enginePromise = undefined
      throw error
    })
  }
  return enginePromise
}

const READERS = {
  step: 'ReadStepFile',
  stp: 'ReadStepFile',
  iges: 'ReadIgesFile',
  igs: 'ReadIgesFile',
  brep: 'ReadBrepFile',
} as const

/** 把一份 CAD 文件解析成 `THREE.Group`。不支持时抛错，由调用方转成人话。 */
export async function parseCadModel(extension: string, bytes: Uint8Array): Promise<THREE.Group> {
  const reader = READERS[extension as keyof typeof READERS]
  if (reader === undefined) throw new Error(`不支持的工程模型格式：${extension}`)
  const engine = await loadEngine()
  const result = engine[reader](bytes, { linearUnit: 'millimeter', linearDeflection: 0.001 })
  if (!result.success || (result.meshes?.length ?? 0) === 0) {
    throw new Error('工程模型解析失败：文件损坏或不含可显示的曲面')
  }
  const group = new THREE.Group()
  for (const mesh of result.meshes ?? []) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(mesh.attributes.position.array as Float32Array, 3),
    )
    geometry.setIndex(mesh.index.array as Uint32Array)
    if (mesh.attributes.normal !== undefined) {
      geometry.setAttribute(
        'normal',
        new THREE.Float32BufferAttribute(mesh.attributes.normal.array as Float32Array, 3),
      )
    } else {
      geometry.computeVertexNormals()
    }
    const color = mesh.color !== undefined
      ? new THREE.Color(mesh.color[0] ?? 0.58, mesh.color[1] ?? 0.7, mesh.color[2] ?? 0.78)
      : new THREE.Color(0x93b4c8)
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.65, side: THREE.DoubleSide })
    const object = new THREE.Mesh(geometry, material)
    object.name = mesh.name ?? ''
    group.add(object)
  }
  return group
}
