// 工业工艺三维场景编译器：把 DSL 编译成 Three.js 场景，不执行模型返回的任何代码。
// 设备族构造器只使用 DSL 中的尺寸与参数，保证同一份输入每次得到相同几何。
import { validateIndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import { routeAllPipelines } from './route.mjs'

const HALF_PI = Math.PI / 2
const DEFAULT_WATER = '#2f7fb5'

// 编译整个场景；options.supports 控制是否生成管道支托，便于导出干净模型。
export function buildIndustrialScene(THREE, input, options = {}) {
  // 编辑器新建的空场景也要能渲染地面，因此允许 equipment 为空。
  const scene = validateIndustrialScene(input, { allowEmpty: true })
  const root = new THREE.Group()
  root.name = scene.name
  const material = createMaterials(THREE)
  if (options.ground !== false) {
    root.add(buildGround(THREE, scene.site, material))
  }
  if (options.grid !== false) {
    root.add(buildGrid(THREE, scene.site))
  }
  for (const equipment of scene.equipment) {
    const group = buildEquipment(THREE, equipment, material)
    group.position.fromArray(equipment.position)
    group.rotation.y = equipment.rotation * Math.PI / 180
    root.add(group)
    // 标签依赖 canvas；Node 端导出时跳过，浏览器与 Electron 正常显示。
    if (options.labels !== false && equipment.label && typeof document !== 'undefined') {
      const label = buildLabel(THREE, equipment)
      label.position.set(equipment.position[0], equipment.position[1] + equipment.size[1] / 2 + 2.2, equipment.position[2])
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
function buildGround(THREE, site, material) {
  const ground = new THREE.Mesh(new THREE.BoxGeometry(site.width, 0.2, site.depth), material.concreteDark)
  ground.position.set(0, -0.1, 0)
  ground.name = 'site-ground'
  ground.userData = { id: 'site-ground', type: 'ground' }
  return ground
}

// 厂区网格：与设备地面同一高度，线框不参与导出 GLB。
function buildGrid(THREE, site) {
  const grid = new THREE.GridHelper(Math.max(site.width, site.depth), Math.round(Math.max(site.width, site.depth) / 2), '#2b3d55', '#1b2738')
  grid.name = 'site-grid'
  grid.userData = { id: 'site-grid', type: 'grid' }
  grid.position.y = 0.02
  return grid
}

// 设备标签：用 canvas 生成透明贴图，位号为主、名称为辅；不依赖 DOM 或字体文件。
function buildLabel(THREE, equipment) {
  const width = 512
  const height = 128
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  context.clearRect(0, 0, width, height)
  context.fillStyle = 'rgba(8, 15, 26, 0.82)'
  context.fillRect(0, 0, width, height)
  context.strokeStyle = 'rgba(120, 180, 230, 0.85)'
  context.lineWidth = 4
  context.strokeRect(2, 2, width - 4, height - 4)
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  // 位号与名称相同（或没有位号）时只画一行；否则标签会把同一个名字上下叠两遍。
  const primary = equipment.tag || equipment.label
  const secondary = equipment.tag && equipment.tag !== equipment.label ? equipment.label : ''
  context.fillStyle = '#e6f2ff'
  context.font = 'bold 52px sans-serif'
  context.fillText(primary, width / 2, secondary ? 46 : height / 2)
  if (secondary) {
    context.fillStyle = '#9fc4e2'
    context.font = '32px sans-serif'
    context.fillText(secondary, width / 2, 96)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }))
  sprite.scale.set(4.5, 1.125, 1)
  sprite.name = `${equipment.id}-label`
  sprite.userData = { id: `${equipment.id}-label`, type: 'label', target: equipment.id }
  return sprite
}

// 释放编译器创建的全部几何与材质。
export function disposeIndustrialScene(root) {
  const materials = new Set()
  root.traverse((object) => {
    object.geometry?.dispose()
    if (object.material) {
      for (const item of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(item)
      }
    }
  })
  for (const item of materials) {
    item.map?.dispose()
    item.dispose()
  }
}

function createMaterials(THREE) {
  return {
    concrete: new THREE.MeshStandardMaterial({ color: '#a9b6c3', roughness: 0.85, metalness: 0.04 }),
    concreteDark: new THREE.MeshStandardMaterial({ color: '#7d8a97', roughness: 0.9, metalness: 0.04 }),
    steel: new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.35, metalness: 0.65 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: '#4b5563', roughness: 0.6, metalness: 0.4 }),
    equipment: new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.45, metalness: 0.35 }),
    tank: new THREE.MeshStandardMaterial({ color: '#c9b458', roughness: 0.55, metalness: 0.2 }),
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

function buildEquipment(THREE, equipment, material) {
  const context = createContext(THREE, equipment, material)
  EQUIPMENT_BUILDERS[equipment.type](context)
  return context.group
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
  const waterHeight = Math.max(0.05, height * 0.86 * fill)
  const water = waterMaterial(THREE, equipment, material)
  const bodyHeight = height * 0.72
  cylinder(radius, bodyHeight, material.tank, [0, height * 0.04, 0])
  add(new THREE.SphereGeometry(radius, 24, 12, 0, Math.PI * 2, 0, HALF_PI), material.tank, [0, height * 0.4, 0])
  add(new THREE.SphereGeometry(radius, 24, 12, 0, Math.PI * 2, HALF_PI, HALF_PI), material.tank, [0, -height * 0.32, 0])
  cylinder(radius - 0.05, waterHeight, water, [0, -height * 0.32 + waterHeight / 2, 0])
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      cylinder(radius * 0.07, height * 0.22, material.steel, [x * radius * 0.62, -height * 0.43, z * radius * 0.62])
    }
  }
  const ladderZ = -radius - 0.08
  for (const x of [-0.22, 0.22]) {
    add(new THREE.BoxGeometry(0.05, height * 0.8, 0.05), material.steel, [x, height * 0.04, ladderZ])
  }
  for (let step = 1; step <= 6; step += 1) {
    add(new THREE.BoxGeometry(0.5, 0.03, 0.03), material.steel, [0, -height * 0.36 + (step * height * 0.8) / 7, ladderZ])
  }
  addCircularRailing(THREE, add, material.steel, { radius: radius + 0.05, y: height * 0.47 })
}

// 卧式离心泵：底座、蜗壳、电机、联轴器与进出口法兰。
function buildPump({ THREE, equipment, material, add, cylinder }) {
  const [width, height, depth] = equipment.size
  add(new THREE.BoxGeometry(width, height * 0.16, depth), material.concreteDark, [0, -height * 0.42, 0])
  const volute = cylinder(height * 0.32, width * 0.34, material.equipment, [width * 0.16, 0, 0], [0, 0, HALF_PI])
  volute.scale.z = depth / height
  add(new THREE.SphereGeometry(height * 0.26, 20, 14), material.equipment, [-width * 0.28, 0, 0]).scale.set(1.4, 1, 1)
  add(new THREE.BoxGeometry(width * 0.32, height * 0.5, depth * 0.7), material.darkSteel, [-width * 0.26, 0, 0])
  cylinder(height * 0.09, width * 0.12, material.steel, [width * 0.02, 0, 0], [0, 0, HALF_PI])
  cylinder(height * 0.13, 0.5, material.steel, [width * 0.16, height * 0.32, 0])
  add(new THREE.TorusGeometry(height * 0.16, 0.04, 8, 20), material.steel, [width * 0.16, height * 0.36, 0], [HALF_PI, 0, 0])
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
  add(new THREE.BoxGeometry(0.7, 0.45, 0.7), material.darkSteel, [0, height / 2 - 0.22, 0])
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
  add(new THREE.BoxGeometry(radius * 2, 0.22, 0.5), material.steel, [0, equipment.size[1] * 0.4, 0])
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
function addCircularRailing(THREE, add, steel, { radius, y, segments = 16 }) {
  for (let index = 0; index < segments; index += 1) {
    const angle = (index * Math.PI * 2) / segments
    add(new THREE.CylinderGeometry(0.035, 0.035, 1.0, 6), steel, [Math.cos(angle) * radius, y - 0.5, Math.sin(angle) * radius])
  }
  add(new THREE.TorusGeometry(radius, 0.035, 6, 48), steel, [0, y, 0], [HALF_PI, 0, 0])
}

// 管线：按路由折线生成管段、弯头球体与支托。
export function buildPipeline(THREE, pipeline, color = '#7fb2d0', supports = true) {
  const group = new THREE.Group()
  group.name = pipeline.id
  group.userData = { id: pipeline.id, medium: pipeline.medium, label: pipeline.label, diameter: pipeline.diameter }
  const surface = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.2 })
  const radius = Math.max(pipeline.diameter, 0.01) / 2
  const points = pipeline.points
  for (let index = 1; index < points.length; index += 1) {
    const start = new THREE.Vector3(...points[index - 1])
    const end = new THREE.Vector3(...points[index])
    const direction = end.clone().sub(start)
    const length = direction.length()
    if (length < 1e-4) {
      continue
    }
    const segment = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16), surface)
    segment.position.copy(start).add(end).multiplyScalar(0.5)
    segment.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
    group.add(segment)
    if (index < points.length - 1) {
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.15, 14, 10), surface)
      elbow.position.fromArray(points[index])
      group.add(elbow)
    }
  }
  if (supports) {
    addPipeSupports(THREE, group, points, radius)
  }
  return group
}

// 支托只加在离地水平管段的中部，避免与设备本体交叉。
function addPipeSupports(THREE, group, points, radius) {
  const surface = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.6, metalness: 0.3 })
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1]
    const end = points[index]
    if (Math.abs(start[1] - end[1]) > 1e-4 || start[1] < 0.6) {
      continue
    }
    const middle = [(start[0] + end[0]) / 2, (start[2] + end[2]) / 2]
    const height = start[1] - radius
    if (height < 0.4) {
      continue
    }
    const post = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.35, radius * 0.45, height, 8), surface)
    post.position.set(middle[0], height / 2, middle[1])
    group.add(post)
  }
}
