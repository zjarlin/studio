/**
 * Three.js 罐体场景：Vue 组件与 Leafer 原生节点共用同一份几何和动画。
 *
 * 这里刻意不碰 DOM 结构：调用方把 `canvas` 挂到自己需要的位置，
 * 或者像 `leafer-node.ts` 那样只在 Leafer 的 `__drawContent` 里 `drawImage`。
 * 因此同一个场景既能验证「Vue 组件叠层」，也能验证「真正画进 Leafer 主画布」。
 */
import * as THREE from 'three'

export interface ThreeTankSceneOptions {
  width?: number
  height?: number
  /** 叶轮转速倍率；0 表示静止，默认 1。 */
  speed?: number
  pixelRatio?: number
}

export interface ThreeTankScene {
  readonly canvas: HTMLCanvasElement
  readonly width: number
  readonly height: number
  /** 更新逻辑尺寸；会同步相机矩阵。 */
  resize(width: number, height: number): void
  /** 更新叶轮转速倍率。 */
  setSpeed(speed: number): void
  /** 渲染一帧；`now` 是毫秒时间戳，缺省用当前时间。 */
  render(now?: number): void
  dispose(): void
}

const BACKGROUND = 0x07121c

function disposeMaterial(material: THREE.Material) {
  // 贴图是本场景自己创建的（没有外部资源），按材质持有的槽位逐个释放。
  for (const value of Object.values(material as unknown as Record<string, unknown>)) {
    const texture = value as THREE.Texture | null
    if (texture instanceof THREE.Texture) texture.dispose()
  }
  material.dispose()
}

/**
 * 释放一棵 Three 子树。共享几何/材质用 Set 去重，避免同一份资源 release 两次。
 * 与 `ModelViewport` 的 `disposeModel` 同一口径：只释放本场景创建的 GPU 资源。
 */
function disposeTree(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  root.traverse((object) => {
    // Mesh / Line / LineSegments / Points 都持有 geometry 与 material；
    // 只认 Mesh 会漏掉 GridHelper 这类辅助对象。
    const drawable = object as THREE.Object3D & {
      geometry?: THREE.BufferGeometry
      material?: THREE.Material | THREE.Material[]
    }
    if (drawable.geometry) geometries.add(drawable.geometry)
    if (!drawable.material) return
    for (const material of Array.isArray(drawable.material) ? drawable.material : [drawable.material]) {
      if (material) materials.add(material)
    }
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) disposeMaterial(material)
}

/** 两点之间的圆柱，用来快速搭管道；返回的几何/材质归场景所有。 */
function pipe(
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  radialSegments = 16
) {
  const direction = new THREE.Vector3().subVectors(end, start)
  const length = direction.length()
  const geometry = new THREE.CylinderGeometry(radius, radius, length, radialSegments, 1, false)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.copy(start).addScaledVector(direction, 0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  return mesh
}

export function createThreeTankScene(options: ThreeTankSceneOptions = {}): ThreeTankScene {
  let width = Math.max(1, Math.round(options.width ?? 260))
  let height = Math.max(1, Math.round(options.height ?? 200))
  let speed = Number.isFinite(options.speed) ? Math.max(0, Number(options.speed)) : 1

  const canvas = document.createElement('canvas')
  canvas.dataset.threeTank = 'canvas'
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(options.pixelRatio ?? Math.min(globalThis.devicePixelRatio || 1, 2))
  renderer.setSize(width, height, false)
  renderer.setClearColor(BACKGROUND, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100)
  camera.position.set(4.4, 3.2, 5.8)
  camera.lookAt(0, 0.72, 0)

  const root = new THREE.Group()
  root.rotation.y = -0.16
  scene.add(root)

  // —— 灯光：冷色环境 + 主光 + 侧面补光 + 罐内点光，保证透明水体也有体积感 ——
  scene.add(new THREE.HemisphereLight(0xa7dcff, 0x08131f, 1.25))
  const key = new THREE.DirectionalLight(0xffffff, 2.1)
  key.position.set(5.5, 8, 6)
  scene.add(key)
  const sideLight = new THREE.DirectionalLight(0x3b82f6, 1.45)
  sideLight.position.set(-5, 3, -4)
  scene.add(sideLight)
  const glow = new THREE.PointLight(0x38bdf8, 2.4, 9, 2)
  glow.position.set(0.2, 2.4, 0.4)
  scene.add(glow)

  const steel = new THREE.MeshStandardMaterial({
    color: 0x8fa9bd,
    metalness: 0.72,
    roughness: 0.32
  })
  const steelDark = new THREE.MeshStandardMaterial({
    color: 0x22384b,
    metalness: 0.55,
    roughness: 0.62
  })
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x6fd5ff,
    metalness: 0.08,
    roughness: 0.12,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false
  })
  const water = new THREE.MeshStandardMaterial({
    color: 0x0f7fbf,
    emissive: 0x063b63,
    emissiveIntensity: 0.9,
    metalness: 0.18,
    roughness: 0.15,
    transparent: true,
    opacity: 0.78
  })
  const surface = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide
  })
  const accent = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.1,
    metalness: 0.35,
    roughness: 0.28
  })

  // —— 底座与格栅 ——
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.2, 0.16, 64), steelDark)
  base.position.y = 0.08
  root.add(base)

  const baseRing = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.035, 12, 80), accent)
  baseRing.rotation.x = Math.PI / 2
  baseRing.position.y = 0.18
  root.add(baseRing)

  const grid = new THREE.GridHelper(5.6, 14, 0x1d4d67, 0x14364a)
  ;(grid.material as THREE.Material).transparent = true
  ;(grid.material as THREE.Material).opacity = 0.42
  grid.position.y = 0.17
  root.add(grid)

  // —— 罐体：外壳 + 水体 + 水面 + 顶圈 ——
  const tankHeight = 1.72
  const tankRadius = 1.02
  const tankBottom = 0.2
  const tankCenter = tankBottom + tankHeight / 2
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(tankRadius, tankRadius, tankHeight, 48, 1, true),
    glass
  )
  shell.position.y = tankCenter
  root.add(shell)

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(tankRadius * 0.93, tankRadius * 0.93, tankHeight * 0.66, 48),
    water
  )
  body.position.y = tankBottom + tankHeight * 0.35
  root.add(body)

  const waterTop = new THREE.Mesh(new THREE.CircleGeometry(tankRadius * 0.9, 56), surface)
  waterTop.rotation.x = -Math.PI / 2
  waterTop.position.y = tankBottom + tankHeight * 0.68
  root.add(waterTop)

  const rim = new THREE.Mesh(new THREE.TorusGeometry(tankRadius, 0.045, 12, 64), steel)
  rim.rotation.x = Math.PI / 2
  rim.position.y = tankBottom + tankHeight
  root.add(rim)
  const rimGlow = new THREE.Mesh(new THREE.TorusGeometry(tankRadius * 0.86, 0.012, 8, 64), accent)
  rimGlow.rotation.x = Math.PI / 2
  rimGlow.position.y = tankBottom + tankHeight - 0.03
  root.add(rimGlow)

  // 罐体三根支腿
  for (let index = 0; index < 3; index += 1) {
    const angle = (index / 3) * Math.PI * 2 + Math.PI / 6
    const x = Math.cos(angle) * (tankRadius + 0.08)
    const z = Math.sin(angle) * (tankRadius + 0.08)
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.08), steelDark)
    leg.position.set(x, 0.11, z)
    root.add(leg)
  }

  // —— 泵：泵体 + 法兰 + 叶轮 ——
  const pumpX = 1.62
  const pumpY = 0.54
  const pumpZ = 0.08
  const pumpBody = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.48, 32), steel)
  pumpBody.rotation.x = Math.PI / 2
  pumpBody.position.set(pumpX, pumpY, pumpZ)
  root.add(pumpBody)

  const volute = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 14, 40), steelDark)
  volute.position.set(pumpX, pumpY, pumpZ + 0.25)
  root.add(volute)

  const flange = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.05, 10, 28), accent)
  flange.position.set(pumpX, pumpY, pumpZ + 0.34)
  root.add(flange)

  const impeller = new THREE.Group()
  impeller.position.set(pumpX, pumpY, pumpZ + 0.39)
  for (let index = 0; index < 6; index += 1) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.3, 0.035), accent)
    blade.rotation.z = (index / 6) * Math.PI * 2
    blade.position.set(Math.cos(blade.rotation.z) * 0.15, Math.sin(blade.rotation.z) * 0.15, 0)
    impeller.add(blade)
  }
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), steel)
  impeller.add(hub)
  root.add(impeller)

  // 电机：泵体后面的小方块 + 散热筋
  const motor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.5), steelDark)
  motor.position.set(pumpX + 0.02, pumpY, pumpZ - 0.45)
  root.add(motor)
  for (let index = 0; index < 3; index += 1) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.025, 0.035), steel)
    fin.position.set(pumpX + 0.02, pumpY - 0.09 + index * 0.09, pumpZ - 0.72)
    root.add(fin)
  }

  // —— 管道：罐底 → 泵入口；泵出口 → 罐顶 ——
  root.add(
    pipe(
      new THREE.Vector3(tankRadius * 0.62, 0.34, 0),
      new THREE.Vector3(pumpX - 0.56, pumpY - 0.08, pumpZ),
      0.095,
      steel
    )
  )
  root.add(
    pipe(
      new THREE.Vector3(pumpX, pumpY + 0.42, pumpZ),
      new THREE.Vector3(pumpX, 1.48, pumpZ),
      0.085,
      steel
    )
  )
  root.add(
    pipe(
      new THREE.Vector3(pumpX, 1.48, pumpZ),
      new THREE.Vector3(tankRadius * 0.58, 1.62, 0),
      0.085,
      steel
    )
  )

  // 管道上的两只阀门（环 + 手柄）
  for (const [x, y, z] of [
    [pumpX, 1.02, pumpZ],
    [1.22, 1.58, 0.04]
  ]) {
    const valve = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 10, 24), accent)
    valve.position.set(x, y, z)
    valve.rotation.x = Math.PI / 2
    root.add(valve)
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.03), steel)
    handle.position.set(x, y + 0.16, z)
    root.add(handle)
  }

  // —— 气泡：共享球几何，逐帧上浮，循环回底部 ——
  const bubbleGeometry = new THREE.SphereGeometry(0.028, 8, 6)
  const bubbleMaterial = new THREE.MeshBasicMaterial({
    color: 0xb8f4ff,
    transparent: true,
    opacity: 0.62
  })
  const bubbles: Array<{ mesh: THREE.Mesh; speed: number; phase: number; radius: number }> = []
  for (let index = 0; index < 18; index += 1) {
    const mesh = new THREE.Mesh(bubbleGeometry, bubbleMaterial)
    const radius = 0.2 + Math.random() * 0.68
    const angle = Math.random() * Math.PI * 2
    mesh.position.set(Math.cos(angle) * radius, 0.25 + Math.random() * 0.9, Math.sin(angle) * radius)
    root.add(mesh)
    bubbles.push({
      mesh,
      speed: 0.12 + Math.random() * 0.2,
      phase: Math.random() * Math.PI * 2,
      radius
    })
  }

  let started = performance.now()
  let last = started

  function render(now = performance.now()) {
    const elapsed = Math.max(0, (now - started) / 1000)
    const delta = Math.min(0.05, Math.max(0, (now - last) / 1000))
    last = now

    impeller.rotation.z += delta * (1.4 + speed * 2.6)
    waterTop.position.y = tankBottom + tankHeight * 0.68 + Math.sin(elapsed * 2.2) * 0.018
    waterTop.scale.setScalar(1 + Math.sin(elapsed * 1.7) * 0.012)
    rimGlow.material.opacity = 0.72 + Math.sin(elapsed * 1.8) * 0.16
    root.rotation.y = -0.16 + Math.sin(elapsed * 0.32) * 0.07

    for (const bubble of bubbles) {
      bubble.mesh.position.y += bubble.speed * delta * (1 + speed * 0.4)
      bubble.mesh.position.x =
        Math.cos(elapsed * 0.8 + bubble.phase) * bubble.radius
      bubble.mesh.position.z =
        Math.sin(elapsed * 0.7 + bubble.phase) * bubble.radius
      if (bubble.mesh.position.y > tankBottom + tankHeight * 0.66) {
        bubble.mesh.position.y = tankBottom + 0.06
      }
    }

    camera.position.x = 4.4 + Math.sin(elapsed * 0.28) * 0.18
    camera.position.y = 3.2 + Math.cos(elapsed * 0.22) * 0.08
    camera.lookAt(0, 0.72, 0)
    renderer.render(scene, camera)
  }

  function resize(nextWidth: number, nextHeight: number) {
    width = Math.max(1, Math.round(nextWidth))
    height = Math.max(1, Math.round(nextHeight))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  function dispose() {
    disposeTree(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }

  // 第一帧立即画出来，避免组件挂载后出现一帧空白。
  render(started)
  started = performance.now()
  last = started

  return {
    canvas,
    get width() {
      return width
    },
    get height() {
      return height
    },
    resize,
    setSpeed(value: number) {
      speed = Number.isFinite(value) ? Math.max(0, value) : 1
    },
    render,
    dispose
  }
}
