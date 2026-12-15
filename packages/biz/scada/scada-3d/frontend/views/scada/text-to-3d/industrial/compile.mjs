// 工业工艺三维场景编译器：把 DSL 编译成 Three.js 场景，不执行模型返回的任何代码。
// 设备族构造器只使用 DSL 中的尺寸与参数，保证同一份输入每次得到相同几何。
import { validateIndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import { routeAllPipelines } from './route.mjs'

const HALF_PI = Math.PI / 2
const DEFAULT_WATER = '#2f7fb5'
const modelInstances = new WeakSet()

// 编译整个场景；options.supports 控制是否生成管道支托，便于导出干净模型。
export function buildIndustrialScene(THREE, input, options = {}) {
  // 编辑器新建的空场景也要能渲染地面，因此允许 equipment 为空。
  const scene = validateIndustrialScene(input, { allowEmpty: true })
  const root = new THREE.Group()
  root.name = scene.name
  if (options.ground !== false) {
    root.add(buildGround(THREE, scene.site))
  }
  if (options.grid !== false) {
    root.add(buildGrid(THREE, scene.site))
  }
  for (const equipment of scene.equipment) {
    const group = buildEquipment(THREE, equipment, options.models)
    group.position.fromArray(equipment.position)
    group.rotation.y = equipment.rotation * Math.PI / 180
    root.add(group)
    // 标签依赖 canvas；Node 端导出时跳过，浏览器与 Electron 正常显示。
    if (options.labels !== false && (equipment.label || equipment.tag) && typeof document !== 'undefined') {
      const label = buildLabel(THREE, equipment)
      label.position.copy(group.position)
      label.position.y = new THREE.Box3().setFromObject(group).max.y
      root.add(label)
    }
  }
  for (const route of routeAllPipelines(scene)) {
    const pipeline = scene.pipelines.find((item) => item.id === route.id)
    const color = scene.media.find((item) => item.id === route.medium)?.color ?? '#7fb2d0'
    root.add(buildPipeline(THREE, { ...pipeline, ...route }, color, options.supports !== false))
  }
  return root
}

// 厂区地面：按 site 尺寸生成薄板，便于判断设备与管线的尺度关系。
function buildGround(THREE, site) {
  const surface = new THREE.MeshStandardMaterial({ color: '#cbd3d6', roughness: 0.94 })
  const ground = new THREE.Mesh(new THREE.BoxGeometry(site.width, 0.16, site.depth), surface)
  ground.position.set(0, -0.08, 0)
  ground.receiveShadow = true
  const base = new THREE.Mesh(new THREE.BoxGeometry(site.width * 0.992, 0.12, site.depth * 0.992),
    new THREE.MeshStandardMaterial({ color: '#596e79', roughness: 0.75 }))
  base.position.y = -0.14
  ground.add(base)
  ground.name = 'site-ground'
  ground.userData = { id: 'site-ground', type: 'ground' }
  return ground
}

// 厂区网格：与设备地面同一高度，线框不参与导出 GLB。
function buildGrid(THREE, site) {
  const halfWidth = site.width / 2
  const halfDepth = site.depth / 2
  const step = Math.max(1, Math.ceil(Math.max(site.width, site.depth) / 48))
  const vertices = []
  for (let column = -Math.floor(halfWidth / step); column <= halfWidth / step; column++) {
    vertices.push(column * step, 0, -halfDepth, column * step, 0, halfDepth)
  }
  for (let row = -Math.floor(halfDepth / step); row <= halfDepth / step; row++) {
    vertices.push(-halfWidth, 0, row * step, halfWidth, 0, row * step)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  const grid = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: '#465e6c', transparent: true, opacity: 0.23, depthWrite: false
  }))
  grid.raycast = () => {}
  grid.name = 'site-grid'
  grid.userData = { id: 'site-grid', type: 'grid' }
  grid.position.y = 0.009
  return grid
}

// 设备标签：用 canvas 生成透明贴图，位号为主、名称为辅；不依赖 DOM 或字体文件。
function buildLabel(THREE, equipment) {
  const primary = equipment.tag || equipment.label
  const secondary = equipment.tag ? equipment.label.replace(equipment.tag, '').trim() : ''
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const font = '600 13px system-ui, sans-serif'
  context.font = font
  const width = Math.min(188, Math.ceil(Math.max(context.measureText(primary).width, context.measureText(secondary).width)) + 30)
  const height = secondary ? 44 : 28
  const stem = 24
  const anchor = equipment.type === 'pump' ? width - 12 : width / 2
  canvas.width = width * 3
  canvas.height = (height + stem) * 3
  context.scale(3, 3)
  context.fillStyle = '#304859'
  context.fillRect(anchor - 0.75, height - 1, 1.5, stem - 2)
  context.beginPath()
  context.arc(anchor, height + stem - 4, 3, 0, Math.PI * 2)
  context.fill()
  context.strokeStyle = '#ffffff'
  context.stroke()
  context.beginPath()
  context.roundRect(0.5, 0.5, width - 1, height - 1, 5)
  context.fillStyle = '#182f3f'
  context.fill()
  context.strokeStyle = '#ffffff80'
  context.stroke()
  context.fillStyle = equipment.color
  context.fillRect(8, 8, 3, height - 16)
  context.textBaseline = 'middle'
  context.fillStyle = '#ffffff'
  context.font = font
  context.fillText(primary, 17, 14, width - 26)
  if (secondary) {
    context.fillStyle = '#c6dae3'
    context.font = '12px system-ui, sans-serif'
    context.fillText(secondary, 17, 30, width - 26)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false
  }))
  sprite.center.set(anchor / width, 0)
  sprite.scale.set(width / 800, (height + stem) / 800, 1)
  sprite.renderOrder = 10
  sprite.name = `${equipment.id}-label`
  sprite.userData = { id: `${equipment.id}-label`, type: 'label', target: equipment.id, width, height: height + stem }
  return sprite
}

// 释放编译器创建的全部几何与材质。
export function disposeIndustrialScene(root) {
  const materials = new Set()
  root.traverse((object) => {
    if (modelInstances.has(object)) {
      for (const item of Array.isArray(object.material) ? object.material : [object.material]) item.dispose()
      return
    }
    object.geometry?.dispose()
    if (object.material) {
      for (const item of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(item)
      }
    }
  })
  for (const item of materials) {
    for (const value of Object.values(item)) {
      if (value?.isTexture) { value.dispose() }
    }
    item.dispose()
  }
}

function createMaterials(THREE, equipment) {
  const paint = new THREE.MeshStandardMaterial({ color: equipment.color, roughness: 0.38, metalness: 0.18 })
  return {
    concrete: new THREE.MeshStandardMaterial({ color: equipment.color, roughness: 0.85, metalness: 0.04 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: '#687d88', roughness: 0.9, metalness: 0.04 }),
    steel: new THREE.MeshStandardMaterial({ color: '#b5c6d0', roughness: 0.48, metalness: 0.36 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: '#344a59', roughness: 0.48, metalness: 0.32 }),
    equipment: paint,
    enamel: new THREE.MeshStandardMaterial({ color: '#147e89', roughness: 0.32, metalness: 0.22 }),
    shell: new THREE.MeshStandardMaterial({ color: '#e0e9ec', roughness: 0.34, metalness: 0.24 }),
    sand: new THREE.MeshStandardMaterial({ color: '#c2b280', roughness: 0.95, metalness: 0.02 }),
    water: new THREE.MeshStandardMaterial({ color: DEFAULT_WATER, roughness: 0.15, metalness: 0.05, transparent: true, opacity: 0.88 })
  }
}

// 为设备组提供几何添加函数：所有子网格都挂在设备组下，选中与导出按设备聚合。
function createContext(THREE, equipment, material) {
  const group = new THREE.Group()
  group.name = equipment.id
  group.userData = {
    id: equipment.id,
    type: equipment.type,
    label: equipment.label,
    tag: equipment.tag,
    binding: equipment.binding,
    animation: animationFor(equipment.type),
    ports: equipment.ports.map((port) => ({ ...port, at: [...port.at] }))
  }
  const add = (geometry, surface, position = [0, 0, 0], rotation) => {
    const mesh = new THREE.Mesh(geometry, surface)
    mesh.castShadow = !surface.transparent
    mesh.receiveShadow = true
    mesh.position.fromArray(position)
    if (rotation) {
      mesh.rotation.set(...rotation)
    }
    group.add(mesh)
    return mesh
  }
  const cylinder = (radius, height, surface, position = [0, 0, 0], rotation) => {
    return add(new THREE.CylinderGeometry(radius, radius, height, 24), surface, position, rotation)
  }
  return { THREE, group, equipment, material, add, cylinder }
}

function buildEquipment(THREE, equipment, models) {
  const context = createContext(THREE, equipment, createMaterials(THREE, equipment))
  const visual = equipment.symbol?.visual
  if (visual?.kind === 'sfc') {
    buildShapes(context, visual)
  } else if (visual?.kind === 'glb') {
    const model = models?.get(visual.modelId)
    if (!model) { throw new Error(`GLB: ${visual.modelId}`) }
    addModel(context, model)
  } else {
    EQUIPMENT_BUILDERS[equipment.type](context)
  }
  return context.group
}

function buildShapes({ THREE, equipment, group, add, material }, visual) {
  const assembly = new THREE.Group()
  assembly.scale.fromArray(equipment.size.map((value, axis) => value / visual.size[axis]))
  group.add(assembly)
  for (const shape of visual.shapes) {
    const geometry = shape.type === 'Sphere' ? new THREE.SphereGeometry(0.5, 28, 18)
      : shape.type === 'Cylinder' ? new THREE.CylinderGeometry(0.5, 0.5, 1, 36) : new THREE.BoxGeometry()
    const surface = shape.color === 'color' ? material.equipment : new THREE.MeshStandardMaterial({ color: shape.color, roughness: 0.44, metalness: 0.18 })
    const mesh = add(geometry, surface, shape.position, shape.rotation.map(THREE.MathUtils.degToRad))
    mesh.scale.fromArray(shape.size)
    mesh.name = shape.type
    assembly.add(mesh)
    if (shape.type === 'Motor') {
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.35, 24), material.darkSteel)
      const rotor = new THREE.Mesh(new THREE.BoxGeometry(0.87, 0.17, 0.24), material.steel)
      rotor.position.y = 0.77
      rotor.userData.spinning = shape.spin && visual.running
      mesh.add(hub, rotor)
    }
  }
}

function addModel({ THREE, equipment, group }, original) {
  const model = original.clone(true)
  const bounds = new THREE.Box3().setFromObject(model, true)
  const extent = bounds.getSize(new THREE.Vector3())
  const scale = new THREE.Vector3().fromArray(equipment.size).divide(extent)
  const wrapper = new THREE.Group()
  wrapper.scale.copy(scale)
  model.position.sub(bounds.getCenter(new THREE.Vector3()))
  model.traverse((node) => {
    node.userData = {}
    if (!node.isMesh) { return }
    node.castShadow = true
    node.receiveShadow = true
    node.material = Array.isArray(node.material) ? node.material.map(item => item.clone()) : node.material.clone()
    modelInstances.add(node)
  })
  wrapper.add(model)
  group.add(wrapper)
}

// 设备动画由类型决定，运行态只切换播放状态，不修改几何。
function animationFor(type) {
  const map = { mixer: 'rotate-y', pump: 'rotate-x', blower: 'rotate-x', scraper: 'rotate-y', motor: 'rotate-x' }
  return map[type] ?? ''
}

// 矩形池：底板、四壁、水面、隔墙、顶部栏杆与爬梯。
function buildBasin({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  const wall = equipment.params.wall ?? 0.3
  const fill = equipment.params.fill ?? 0.7
  const partitions = equipment.params.partitions ?? 0
  const waterHeight = Math.max(0.05, height * fill)
  const water = waterMaterial(THREE, equipment, material)
  add(new THREE.BoxGeometry(width, 0.35, depth), material.concrete, [0, -height / 2 - 0.175, 0])
  add(new THREE.BoxGeometry(width + wall * 2, height, wall), material.concrete, [0, 0, -depth / 2 - wall / 2])
  add(new THREE.BoxGeometry(width + wall * 2, height, wall), material.concrete, [0, 0, depth / 2 + wall / 2])
  add(new THREE.BoxGeometry(wall, height, depth), material.concrete, [-width / 2 - wall / 2, 0, 0])
  add(new THREE.BoxGeometry(wall, height, depth), material.concrete, [width / 2 + wall / 2, 0, 0])
  add(new THREE.BoxGeometry(width - wall * 2, waterHeight, depth - wall * 2), water, [0, -height / 2 + waterHeight / 2, 0])
  for (let index = 1; index <= partitions; index += 1) {
    const x = -width / 2 + (index * (width - wall * 2)) / (partitions + 1)
    add(new THREE.BoxGeometry(wall, height, depth - wall * 2), material.concrete, [x, 0, 0])
  }
  addRailing(THREE, add, material.steel, { width, depth, y: height / 2 + 1.05, inset: 0.4 })
  const ladderHeight = height + 1.1
  const ladderZ = depth / 2 - 0.12
  for (const x of [-0.3, 0.3]) {
    add(new THREE.BoxGeometry(0.06, ladderHeight, 0.06), material.steel, [x, ladderHeight / 2 - height / 2, ladderZ])
  }
  for (let step = 1; step <= 7; step += 1) {
    add(new THREE.BoxGeometry(0.66, 0.04, 0.04), material.steel, [0, -height / 2 + (step * ladderHeight) / 8, ladderZ])
  }
}

// 圆形池：筒壁、顶圈、底板、水面、环形栏杆与中心刮泥桥。
function buildCircularBasin({ THREE, equipment, material, add, cylinder }) {
  const diameter = Math.max(equipment.size[0], 0.1)
  const height = equipment.size[1]
  const radius = diameter / 2
  const wall = equipment.params.wall ?? 0.35
  const fill = equipment.params.fill ?? 0.85
  const waterHeight = Math.max(0.05, height * fill)
  const water = waterMaterial(THREE, equipment, material)
  add(new THREE.CylinderGeometry(radius, radius, 0.35, 48), material.concrete, [0, -height / 2 - 0.175, 0])
  // 池壁使用开口圆柱，顶部不加盖，保证能看到水面与刮泥桥。
  add(new THREE.CylinderGeometry(radius - wall / 2, radius - wall / 2, height, 48, 1, true), material.concrete, [0, 0, 0])
  add(new THREE.TorusGeometry(radius - wall / 2, wall / 2, 8, 48), material.concrete, [0, height / 2, 0], [HALF_PI, 0, 0])
  cylinder(radius - wall, waterHeight, water, [0, -height / 2 + waterHeight / 2, 0])
  addCircularRailing(THREE, add, material.steel, { radius: radius - 0.15, y: height / 2 + 0.95 })
  if (equipment.params.bridge) {
    add(new THREE.BoxGeometry(radius * 2 + 0.6, 0.25, 1.4), material.steel, [0, height / 2 + 0.85, 0])
    add(new THREE.BoxGeometry(radius * 2 + 0.6, 0.06, 0.06), material.steel, [0, height / 2 + 2.0, -0.62])
    add(new THREE.BoxGeometry(radius * 2 + 0.6, 0.06, 0.06), material.steel, [0, height / 2 + 2.0, 0.62])
  }
  if (equipment.params.scraper) {
    cylinder(0.35, height * 0.9, material.darkSteel, [0, -height / 2 + height * 0.45, 0])
    add(new THREE.BoxGeometry(radius * 1.9, 0.22, 0.22), material.darkSteel, [0, -height / 2 + 0.55, 0])
    for (const sign of [-1, 1]) {
      add(new THREE.BoxGeometry(0.2, 0.5, 0.9), material.steel, [sign * radius * 0.85, -height / 2 + 0.35, 0])
    }
  }
}

// 立式储罐：筒体、上下封头、支腿、液位、爬梯与顶部栏杆。
function buildTank({ THREE, equipment, material, add, cylinder }) {
  const [diameter, height] = equipment.size
  const radius = diameter / 2
  const fill = equipment.params.fill ?? 0.75
  const trim = Math.min(radius * 0.018, height * 0.01)
  const ring = (at, thickness, surface) => {
    add(new THREE.CylinderGeometry(radius + trim, radius + trim, height * thickness, 48), surface, [0, height * at, 0])
  }
  add(new THREE.CylinderGeometry(radius, radius, height * 0.72, 48), material.shell)
  for (const side of [-1, 1]) {
    const cap = new THREE.SphereGeometry(radius, 48, 12, 0, Math.PI * 2, side < 0 ? HALF_PI : 0, HALF_PI)
    add(cap, material.steel, [0, side * height * 0.36, 0]).scale.y = height * 0.09 / radius
    ring(side * 0.36, 0.022, material.darkSteel)
  }
  ring(0.235, 0.102, material.equipment)
  ring(0.149, 0.023, material.equipment)
  ring(-0.266, 0.014, material.steel)
  cylinder(radius * 0.86, height * 0.12, material.darkSteel, [0, -height * 0.427, 0])
  cylinder(radius * 1.03, height * 0.032, material.steel, [0, -height * 0.484, 0])
  cylinder(radius * 0.19, height * 0.05, material.darkSteel, [0, height * 0.462, 0])
  cylinder(radius * 0.24, height * 0.017, material.equipment, [0, height * 0.49, 0])
  const gauge = (width, length, offset, distance, surface) => {
    const angle = -0.83
    add(new THREE.BoxGeometry(radius * width, height * length, trim * 2), surface,
      [Math.sin(angle) * distance, height * offset, Math.cos(angle) * distance], [0, angle, 0])
  }
  gauge(0.12, 0.56, -0.025, radius + trim, material.darkSteel)
  if (fill > 0) {
    gauge(0.065, 0.52 * fill, -0.285 + 0.26 * fill, radius + trim * 2.1, waterMaterial(THREE, equipment, material))
  }
  const ladderZ = radius + trim * 3
  const spacing = Math.min(radius * 0.19, 0.28)
  for (const sign of [-1, 1]) {
    cylinder(trim, height * 0.92, material.darkSteel, [sign * spacing, 0, ladderZ])
  }
  for (let step = 1; step < 12; step++) {
    add(new THREE.BoxGeometry(2 * spacing, trim, trim), material.darkSteel, [0, height * (step / 12 - 0.5) * 0.92, ladderZ])
  }
  addCircularRailing(THREE, add, material.darkSteel, {
    radius: radius * 0.95, y: height * 0.5, rise: height * 0.13, thickness: trim, segments: 10
  })
}

// 卧式离心泵：底座、蜗壳、电机、联轴器与进出口法兰。
function buildPump({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  const radius = Math.min(height, depth)
  const shaft = (at, length, size, surface) => cylinder(radius * size, width * length, surface, [width * at, 0, 0], [0, 0, HALF_PI])
  add(new THREE.BoxGeometry(width, height * 0.13, depth), material.concreteDark, [0, -height * 0.435, 0])
  add(new THREE.BoxGeometry(width * 0.96, height * 0.055, depth * 0.94), material.steel, [0, -height * 0.345, 0])
  for (const side of [-1, 1]) {
    add(new THREE.BoxGeometry(width * 0.22, height * 0.18, depth * 0.46), material.darkSteel, [side * width * 0.23, -height * 0.24, 0])
  }
  shaft(-0.235, 0.38, 0.26, material.enamel)
  shaft(-0.431, 0.045, 0.27, material.darkSteel)
  shaft(-0.46, 0.02, 0.18, material.steel)
  for (let index = 0; index < 10; index++) {
    const angle = Math.PI * 2 * index / 10
    add(new THREE.BoxGeometry(width * 0.29, radius * 0.055, radius * 0.027), material.enamel,
      [-width * 0.23, Math.cos(angle) * radius * 0.273, Math.sin(angle) * radius * 0.273], [angle, 0, 0])
  }
  add(new THREE.BoxGeometry(width * 0.14, height * 0.13, depth * 0.25), material.darkSteel, [-width * 0.24, height * 0.28, 0])
  shaft(0.052, 0.21, 0.116, material.steel)
  shaft(0.19, 0.17, 0.31, material.enamel)
  shaft(0.28, 0.05, 0.3, material.equipment)
  shaft(0.36, 0.16, 0.112, material.enamel)
  shaft(0.445, 0.035, 0.185, material.steel)
  cylinder(radius * 0.1, height * 0.22, material.enamel, [width * 0.195, height * 0.345, 0])
  cylinder(radius * 0.16, height * 0.055, material.steel, [width * 0.195, height * 0.47, 0])
}

// 罗茨鼓风机：底座、两个转子筒体、电机、进出口。
function buildBlower({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  add(new THREE.BoxGeometry(width, height * 0.15, depth), material.concreteDark, [0, -height * 0.42, 0])
  for (const z of [-depth * 0.18, depth * 0.18]) {
    cylinder(height * 0.26, width * 0.62, material.equipment, [0, 0, z], [0, 0, HALF_PI])
  }
  add(new THREE.BoxGeometry(width * 0.34, height * 0.55, depth * 0.8), material.darkSteel, [-width * 0.36, 0, 0])
  cylinder(height * 0.12, depth * 0.5, material.steel, [width * 0.34, height * 0.2, 0], [HALF_PI, 0, 0])
}

// 电动机：底座、卧式机壳、端盖、散热环、出轴与接线盒；无工艺端口，只作驱动件。
function buildMotor({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  const radius = height * 0.32
  add(new THREE.BoxGeometry(width, height * 0.14, depth * 0.8), material.concreteDark, [0, -height * 0.43, 0])
  // 机壳沿 X 轴卧放；端盖略大于机壳，俯视时能看出轴向。
  cylinder(radius, width * 0.62, material.equipment, [0, height * 0.02, 0], [0, 0, HALF_PI])
  for (const x of [-width * 0.31, width * 0.31]) {
    cylinder(radius * 1.02, width * 0.05, material.darkSteel, [x, height * 0.02, 0], [0, 0, HALF_PI])
  }
  for (const x of [-width * 0.16, 0, width * 0.16]) {
    add(new THREE.TorusGeometry(radius, 0.035, 8, 24), material.steel, [x, height * 0.02, 0], [0, HALF_PI, 0])
  }
  cylinder(radius * 0.22, width * 0.16, material.steel, [width * 0.42, height * 0.02, 0], [0, 0, HALF_PI])
  add(new THREE.BoxGeometry(width * 0.18, height * 0.16, depth * 0.3), material.darkSteel, [-width * 0.08, height * 0.02 + radius, 0])
}

// 搅拌器：顶部电机、立轴与多层桨叶。
function buildMixer({ THREE, equipment, material, add, cylinder }) {
  const height = equipment.size[1]
  const blades = equipment.params.blades ?? 3
  add(new THREE.BoxGeometry(0.7, 0.45, 0.7), material.equipment, [0, height / 2 - 0.22, 0])
  cylinder(0.08, height - 0.4, material.steel, [0, -0.2, 0])
  for (let index = 0; index < blades; index += 1) {
    const angle = (index * Math.PI * 2) / blades
    add(new THREE.BoxGeometry(1.1, 0.06, 0.22), material.steel, [Math.cos(angle) * 0.55, -height / 2 + 0.4, Math.sin(angle) * 0.55], [0, -angle, 0])
  }
}

// 刮泥机：中心立柱、横桥、刮臂与刮板。
function buildScraper({ THREE, equipment, material, add, cylinder }) {
  const radius = Math.max(equipment.size[0], 0.1) / 2
  cylinder(0.3, equipment.size[1], material.darkSteel)
  add(new THREE.BoxGeometry(radius * 2, 0.22, 0.5), material.equipment, [0, equipment.size[1] * 0.4, 0])
  for (const sign of [-1, 1]) {
    add(new THREE.BoxGeometry(radius * 0.9, 0.16, 0.16), material.darkSteel, [sign * radius * 0.45, -equipment.size[1] * 0.3, 0])
    add(new THREE.BoxGeometry(0.18, 0.5, 0.9), material.steel, [sign * radius * 0.8, -equipment.size[1] * 0.4, 0])
  }
}

// 阀门：阀体、法兰与手轮。
function buildValve({ THREE, equipment, material, add, cylinder }) {
  const [width, height] = equipment.size
  cylinder(Math.min(width, height) * 0.3, width, material.equipment, [0, 0, 0], [0, 0, HALF_PI])
  for (const x of [-width / 2, width / 2]) {
    add(new THREE.TorusGeometry(Math.min(width, height) * 0.34, 0.04, 8, 20), material.steel, [x, 0, 0], [0, HALF_PI, 0])
  }
  cylinder(0.06, height * 0.5, material.steel, [0, height * 0.35, 0])
  if (equipment.params.wheel) {
    add(new THREE.TorusGeometry(height * 0.22, 0.05, 8, 20), material.darkSteel, [0, height * 0.62, 0], [HALF_PI, 0, 0])
  }
}

// 滤池：箱体、砾石承托层、石英砂滤料层、水面、集水槽与布水支管。
// 滤料层厚度固定占 30%，与液位参数无关 —— 液位只表示滤层以上的水深。
function buildFilter({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  const wall = equipment.params.wall ?? 0.3
  const fill = equipment.params.fill ?? 0.75
  const water = waterMaterial(THREE, equipment, material)
  const inner = [width - wall * 2, depth - wall * 2]
  const mediaHeight = height * 0.3
  // 底板、四壁：滤池按重力流设计，池体高于地面。
  add(new THREE.BoxGeometry(width, 0.3, depth), material.concrete, [0, -height / 2 - 0.15, 0])
  add(new THREE.BoxGeometry(width + wall * 2, height, wall), material.concrete, [0, 0, -depth / 2 - wall / 2])
  add(new THREE.BoxGeometry(width + wall * 2, height, wall), material.concrete, [0, 0, depth / 2 + wall / 2])
  add(new THREE.BoxGeometry(wall, height, depth), material.concrete, [-width / 2 - wall / 2, 0, 0])
  add(new THREE.BoxGeometry(wall, height, depth), material.concrete, [width / 2 + wall / 2, 0, 0])
  // 承托层（砾石）+ 滤料层（石英砂）：两层不同材质，俯视时能看出滤池与普通水池的区别。
  add(new THREE.BoxGeometry(inner[0], 0.12, inner[1]), material.darkSteel, [0, -height / 2 + 0.06, 0])
  add(new THREE.BoxGeometry(inner[0], mediaHeight, inner[1]), material.sand, [0, -height / 2 + 0.12 + mediaHeight / 2, 0])
  // 滤层以上的水深；fill 表示这部分水深的占比，不是池深占比。
  const freeboard = Math.max(0.05, height - mediaHeight - 0.12)
  const waterHeight = Math.max(0.05, freeboard * fill)
  add(new THREE.BoxGeometry(inner[0], waterHeight, inner[1]), water, [0, -height / 2 + 0.12 + mediaHeight + waterHeight / 2, 0])
  // 上部集水槽：沿 Z 向一道，收集反冲洗排水。
  add(new THREE.BoxGeometry(inner[0] * 0.18, 0.28, inner[1]), material.darkSteel, [width * 0.3, height / 2 - 0.2, 0])
  // 布水支管：一根干管 + 三根下垂支管，插到滤层上方。
  cylinder(0.08, inner[0] * 0.9, material.steel, [0, height / 2 + 0.18, -inner[1] * 0.3], [0, 0, HALF_PI])
  for (const x of [-0.28, 0, 0.28]) {
    cylinder(0.05, height * 0.45, material.steel, [inner[0] * x, height / 2 - height * 0.22, -inner[1] * 0.3])
  }
  addRailing(THREE, add, material.steel, { width, depth, y: height / 2 + 0.95, inset: 0.4 })
}

// 管壳式换热器：鞍座、壳体、两端封头、上下管程接管与膨胀节。
// 壳程与管程各自的接管位置不同，2D 图元的 cold/hot 端口分别落在顶部与底部。
function buildHeatExchanger({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  const radius = Math.max(height * 0.34, 0.12)
  const length = Math.max(width * 0.6, 0.6)
  // 两个鞍座落地，壳体悬空 —— 与泵/风机的底座在视觉上区分开。
  for (const x of [-length * 0.3, length * 0.3]) {
    add(new THREE.BoxGeometry(length * 0.09, height * 0.36, depth * 0.6), material.concreteDark, [x, -height * 0.36, 0])
  }
  cylinder(radius, length, material.equipment, [0, 0, 0], [0, 0, HALF_PI])
  // 两端封头：半球沿 Z 轴转到壳体轴向（局部 +Y 变成世界 ±X），再压缩轴向 55% 成椭球封头。
  for (const sign of [-1, 1]) {
    const cap = add(new THREE.SphereGeometry(radius, 20, 12, 0, Math.PI * 2, 0, HALF_PI), material.equipment,
      [sign * length / 2, 0, 0], [0, 0, -sign * HALF_PI])
    cap.scale.set(1, 0.55, 1)
  }
  // 壳体法兰与膨胀节
  for (const x of [-length / 2 + 0.06, length / 2 - 0.06]) {
    add(new THREE.TorusGeometry(radius * 1.04, 0.05, 8, 24), material.steel, [x, 0, 0], [0, HALF_PI, 0])
  }
  // 管程接管：顶部进水、底部出水，管径明显小于壳体。
  for (const [y, height2] of [[radius, height * 0.22], [-radius, height * 0.22]]) {
    cylinder(radius * 0.26, height2, material.steel, [length * 0.22, y + Math.sign(y) * height2 / 2, 0])
  }
  // 壳程接管：两端侧面，与管程分开。
  for (const x of [-length * 0.34, length * 0.34]) {
    cylinder(0.07, depth * 0.28, material.steel, [x, radius * 0.86, 0], [HALF_PI, 0, 0])
  }
}

// 机械通风冷却塔：集水池、收口塔身、填料层、顶部风筒与风机叶片。
function buildCoolingTower({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  const radius = Math.max(width, depth) / 2
  const fill = equipment.params.fill ?? 0.35
  const water = waterMaterial(THREE, equipment, material)
  // 集水池在水面以上开敞，方便看到水位。
  add(new THREE.CylinderGeometry(radius * 1.02, radius * 1.02, height * 0.24, 40, 1, true), material.concrete, [0, -height * 0.38, 0])
  add(new THREE.CylinderGeometry(radius, radius, 0.3, 40), material.concrete, [0, -height * 0.5 + 0.15, 0])
  const waterHeight = Math.max(0.05, height * 0.18 * fill)
  cylinder(radius * 0.96, waterHeight, water, [0, -height * 0.5 + 0.3 + waterHeight / 2, 0])
  // 塔身：下大上小的双曲面近似（两段圆柱），开口不封顶。
  add(new THREE.CylinderGeometry(radius * 0.86, radius * 0.98, height * 0.26, 40, 1, true), material.equipment, [0, -height * 0.14, 0])
  add(new THREE.CylinderGeometry(radius * 0.62, radius * 0.86, height * 0.3, 40, 1, true), material.equipment, [0, height * 0.14, 0])
  // 填料层：塔身下部的一圈深色环，与光筒塔身区分。
  add(new THREE.CylinderGeometry(radius * 0.9, radius * 0.9, height * 0.1, 40, 1, true), material.darkSteel, [0, -height * 0.12, 0])
  // 顶部风筒 + 风机叶片 + 立式电机。
  add(new THREE.CylinderGeometry(radius * 0.56, radius * 0.62, height * 0.06, 32, 1, true), material.darkSteel, [0, height * 0.32, 0])
  cylinder(radius * 0.08, height * 0.12, material.darkSteel, [0, height * 0.36, 0])
  for (let index = 0; index < 5; index += 1) {
    const angle = (index * Math.PI * 2) / 5
    add(new THREE.BoxGeometry(radius * 0.5, 0.04, radius * 0.14), material.steel, [Math.cos(angle) * radius * 0.26, height * 0.35, Math.sin(angle) * radius * 0.26], [0, -angle, 0])
  }
  cylinder(radius * 0.1, height * 0.06, material.steel, [0, height * 0.4, 0])
}

const EQUIPMENT_BUILDERS = {
  basin: buildBasin,
  'circular-basin': buildCircularBasin,
  tank: buildTank,
  pump: buildPump,
  blower: buildBlower,
  mixer: buildMixer,
  scraper: buildScraper,
  motor: buildMotor,
  valve: buildValve,
  filter: buildFilter,
  'heat-exchanger': buildHeatExchanger,
  'cooling-tower': buildCoolingTower
}

function waterMaterial(THREE, equipment, material) {
  const color = equipment.params.waterColor
  if (!color) {
    return material.water
  }
  return new THREE.MeshStandardMaterial({ color, roughness: 0.15, metalness: 0.05, transparent: true, opacity: 0.88 })
}

// 矩形栏杆：四角立柱、顶横杆与中横杆。
// inset 只影响栏杆内缩距离；窄池（width/2 < inset）必须收敛到边界，
// 否则 halfWidth 为负，横杆会反向拉出池外。
function addRailing(THREE, add, steel, { width, depth, y, inset }) {
  const halfWidth = Math.max(0.05, width / 2 - inset)
  const halfDepth = Math.max(0.05, depth / 2 - inset)
  for (const z of [-halfDepth, halfDepth]) {
    for (const x of [-halfWidth, halfWidth]) {
      add(new THREE.CylinderGeometry(0.04, 0.04, 1.05, 8), steel, [x, y - 0.52, z])
    }
  }
  // 沿 X 的两道横杆落在 ±halfDepth；沿 Z 的两道落在 ±halfWidth。
  for (const z of [-halfDepth, halfDepth]) {
    add(new THREE.BoxGeometry(halfWidth * 2, 0.05, 0.05), steel, [0, y, z])
  }
  for (const x of [-halfWidth, halfWidth]) {
    add(new THREE.BoxGeometry(0.05, 0.05, halfDepth * 2), steel, [x, y, 0])
  }
}

// 圆形栏杆：沿圆周均布立柱与环形扶手。
function addCircularRailing(THREE, add, steel, { radius, y, segments = 16, rise = 1, thickness = 0.035 }) {
  for (let index = 0; index < segments; index += 1) {
    const angle = (index * Math.PI * 2) / segments
    add(new THREE.CylinderGeometry(thickness, thickness, rise, 6), steel, [Math.cos(angle) * radius, y - rise / 2, Math.sin(angle) * radius])
  }
  add(new THREE.TorusGeometry(radius, thickness, 6, 48), steel, [0, y, 0], [HALF_PI, 0, 0])
}

// 管段和弯头沿同一条中心线相切，短段两端各最多裁去四成。
export function buildPipeline(THREE, pipeline, color = '#7fb2d0', supports = true) {
  const group = new THREE.Group()
  group.name = pipeline.id
  group.userData = { id: pipeline.id, medium: pipeline.medium, label: pipeline.label, diameter: pipeline.diameter }
  const surface = new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.16 })
  const metal = new THREE.MeshStandardMaterial({ color: '#8ca0ad', roughness: 0.44, metalness: 0.36 })
  const radius = Math.max(pipeline.diameter, 0.01) / 2
  const points = pipeline.points.map(point => new THREE.Vector3(...point))
  const up = new THREE.Vector3(0, 1, 0)
  const part = (geometry, material, center) => {
    const mesh = new THREE.Mesh(geometry, material)
    if (center) { mesh.position.copy(center) }
    mesh.castShadow = true
    group.add(mesh)
    return mesh
  }
  let start = points[0]
  for (let index = 1; index < points.length; index += 1) {
    const corner = points[index]
    const next = points[index + 1]
    const direction = corner.clone().sub(start).normalize()
    const end = corner.clone()
    let after = corner
    if (next) {
      const outgoing = next.clone().sub(corner).normalize()
      const bend = Math.min(radius * 2.5, corner.distanceTo(points[index - 1]) * 0.4, corner.distanceTo(next) * 0.4)
      if (bend > 0.0001 && Math.abs(direction.dot(outgoing)) < 0.999) {
        end.addScaledVector(direction, -bend)
        after = corner.clone().addScaledVector(outgoing, bend)
        const path = new THREE.QuadraticBezierCurve3(end, corner, after)
        part(new THREE.TubeGeometry(path, 8, radius, 16, false), surface)
      }
    }
    const length = end.distanceTo(start)
    const middle = start.clone().lerp(end, 0.5)
    start = after
    if (length < 0.0001) { continue }
    const segment = part(new THREE.CylinderGeometry(radius, radius, length, 16), surface, middle)
    segment.quaternion.setFromUnitVectors(up, direction)
    if (length > radius * 6) {
      for (const side of [-1, 1]) {
        const center = middle.clone().addScaledVector(direction, side * (length / 2 - radius))
        const collar = part(new THREE.CylinderGeometry(radius * 1.28, radius * 1.28, radius * 0.66, 16), metal, center)
        collar.quaternion.copy(segment.quaternion)
      }
    }
    const height = middle.y - radius
    if (!supports || Math.abs(direction.y) > 0.001 || height < 0.5 || length < Math.max(1.2, radius * 8)) { continue }
    const width = Math.max(0.09, radius * 1.5)
    part(new THREE.BoxGeometry(width, height, width), metal).position.set(middle.x, height / 2, middle.z)
    part(new THREE.BoxGeometry(width * 3, 0.12, width * 3), metal).position.set(middle.x, 0.06, middle.z)
    part(new THREE.BoxGeometry(width * 2.5, width, width * 2.5), metal).position.set(middle.x, height - width / 2, middle.z)
  }
  return group
}
