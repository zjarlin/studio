/**
 * 3D 模型：Three.js 渲染，按扩展名选加载器。
 *
 * 覆盖 17 种格式，分成四类返回形态：
 * - `gltf`   → GLTFLoader（Web 标准，`parseAsync` 回整个 gltf 对象，取 `.scene`）
 * - `collada`→ ColladaLoader（`parse` 回 `{ scene }`）
 * - `object` → OBJ / FBX / 3MF（直接回 `Object3D`；OBJ、FBX 吃文本）
 * - `geometry`/`points` → STL / PLY / VTK / PCD / XYZ（回 `BufferGeometry` 或 `Points`）
 *
 * STEP / IGES / BREP 走 `step.ts` 的 OpenCascade 路径，不在这里。
 *
 * 相机与光照按模型包围盒的尺度算（工程图常以毫米为单位，半径可能上万），
 * 所以不能用固定的 `near/far` 与光照强度。
 */
import * as THREE from 'three'
import type { Viewer } from './contract.ts'

/** 各类加载器的动态 import：只有打开对应文件时才下载那个 chunk。 */
const LOADERS: Record<
  string,
  () => Promise<{ kind: 'gltf' | 'collada' | 'object' | 'geometry' | 'points'; Loader: new () => LoaderLike }>
> = {
  glb: () => import('three/examples/jsm/loaders/GLTFLoader.js').then((m) => ({ kind: 'gltf', Loader: m.GLTFLoader })),
  gltf: () => import('three/examples/jsm/loaders/GLTFLoader.js').then((m) => ({ kind: 'gltf', Loader: m.GLTFLoader })),
  obj: () => import('three/examples/jsm/loaders/OBJLoader.js').then((m) => ({ kind: 'object', Loader: m.OBJLoader })),
  stl: () => import('three/examples/jsm/loaders/STLLoader.js').then((m) => ({ kind: 'geometry', Loader: m.STLLoader })),
  ply: () => import('three/examples/jsm/loaders/PLYLoader.js').then((m) => ({ kind: 'geometry', Loader: m.PLYLoader })),
  fbx: () => import('three/examples/jsm/loaders/FBXLoader.js').then((m) => ({ kind: 'object', Loader: m.FBXLoader })),
  dae: () => import('three/examples/jsm/loaders/ColladaLoader.js').then((m) => ({ kind: 'collada', Loader: m.ColladaLoader })),
  '3mf': () => import('three/examples/jsm/loaders/3MFLoader.js').then((m) => ({ kind: 'object', Loader: m.ThreeMFLoader })),
  vtk: () => import('three/examples/jsm/loaders/VTKLoader.js').then((m) => ({ kind: 'geometry', Loader: m.VTKLoader })),
  pcd: () => import('three/examples/jsm/loaders/PCDLoader.js').then((m) => ({ kind: 'points', Loader: m.PCDLoader })),
  xyz: () => import('three/examples/jsm/loaders/XYZLoader.js').then((m) => ({ kind: 'points', Loader: m.XYZLoader })),
}

/** three 的加载器没有统一基类，这里只声明实际用到的四个方法。 */
interface LoaderLike {
  parse(data: unknown, path?: string): unknown
  parseAsync?(data: unknown, path?: string): Promise<unknown>
}

const CAD_EXTENSIONS = new Set(['step', 'stp', 'iges', 'igs', 'brep'])

function toMesh(geometry: THREE.BufferGeometry | undefined, points: boolean): THREE.Object3D | null {
  if (geometry === undefined || geometry.attributes.position === undefined) return null
  if (geometry.attributes.normal === undefined) geometry.computeVertexNormals()
  if (points) {
    return new THREE.Points(geometry, new THREE.PointsMaterial({ size: 1, color: 0x93b4c8 }))
  }
  return new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: 0x93b4c8, metalness: 0.1, roughness: 0.75 }),
  )
}

/** 把不同加载器的返回值归一成 `Object3D`。 */
async function parse(extension: string, bytes: Uint8Array): Promise<THREE.Object3D | null> {
  if (CAD_EXTENSIONS.has(extension)) {
    const { parseCadModel } = await import('./step.ts')
    return parseCadModel(extension, bytes)
  }
  const factory = LOADERS[extension]
  if (factory === undefined) throw new Error(`不支持的模型格式：${extension}`)
  const entry = await factory()
  const loader = new entry.Loader()
  const buffer = bytes.slice().buffer

  switch (entry.kind) {
    case 'gltf': {
      if (loader.parseAsync === undefined) throw new Error('GLTFLoader 缺少 parseAsync')
      const gltf = (await loader.parseAsync(buffer, '')) as { scene?: THREE.Object3D }
      return gltf?.scene ?? null
    }
    case 'collada': {
      const result = loader.parse(new TextDecoder().decode(bytes), '') as { scene?: THREE.Object3D }
      return result?.scene ?? null
    }
    case 'object': {
      if (extension === 'obj' || extension === 'fbx') {
        return (loader.parse(new TextDecoder().decode(bytes), '') as THREE.Object3D | undefined) ?? null
      }
      return (loader.parse(buffer) as THREE.Object3D | undefined) ?? null
    }
    case 'points': {
      const result = loader.parse(buffer) as THREE.Object3D | THREE.BufferGeometry
      if ((result as THREE.Object3D).isObject3D === true) return result as THREE.Object3D
      return toMesh(result as THREE.BufferGeometry, true)
    }
    default: {
      return toMesh(loader.parse(buffer) as THREE.BufferGeometry, false)
    }
  }
}

const viewer: Viewer = async (container, file, helpers) => {
  const object = await parse(file.extension, file.bytes)
  if (object === null) throw new Error(`无法解析 ${file.extension.toUpperCase()} 模型`)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x11161c)
  scene.add(object)

  const box = new THREE.Box3().setFromObject(object)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const radius = Math.max(size.x, size.y, size.z) || 1

  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.1))
  const key = new THREE.DirectionalLight(0xffffff, 1.4)
  key.position.set(radius, radius, radius)
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xffffff, 0.5)
  fill.position.set(-radius, -radius, -radius)
  scene.add(fill)

  const camera = new THREE.PerspectiveCamera(45, 1, radius / 1000, radius * 1000)
  // 工程软件是 Z 轴向上；其它格式是 Y 轴向上，保持默认。
  if (CAD_EXTENSIONS.has(file.extension)) camera.up.set(0, 0, 1)
  camera.position.set(center.x + radius * 1.4, center.y + radius * 1.1, center.z + radius * 1.6)
  camera.lookAt(center)

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%'
  container.replaceChildren(renderer.domElement)

  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js')
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.copy(center)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.update()

  const resize = (): void => {
    const width = container.clientWidth || 800
    const height = container.clientHeight || 520
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(container)

  let running = true
  const frame = (): void => {
    if (!running) return
    controls.update()
    renderer.render(scene, camera)
    requestAnimationFrame(frame)
  }
  frame()

  let triangles = 0
  let vertices = 0
  object.traverse((node) => {
    const geometry = (node as THREE.Mesh).geometry
    if (geometry?.attributes?.position === undefined) return
    vertices += geometry.attributes.position.count
    triangles += geometry.index !== null && geometry.index !== undefined
      ? geometry.index.count / 3
      : geometry.attributes.position.count / 3
  })
  helpers.report(
    `已解析 ${file.extension.toUpperCase()} 模型 · 三角面 ${Math.round(triangles)} 个 · 顶点 ${vertices} 个 · 尺寸 ${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)}`,
  )

  return () => {
    running = false
    observer.disconnect()
    controls.dispose()
    renderer.dispose()
    object.traverse((node) => {
      const mesh = node as THREE.Mesh
      mesh.geometry?.dispose()
      const material = mesh.material
      if (Array.isArray(material)) material.forEach((item) => item.dispose())
      else material?.dispose()
    })
  }
}

export default viewer
