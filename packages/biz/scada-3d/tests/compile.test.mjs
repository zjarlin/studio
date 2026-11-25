import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildIndustrialScene } from '../frontend/views/scada/text-to-3d/industrial/compile.mjs'

// three 是宿主（ui/）提供的运行时依赖，不是本包的依赖；找不到就跳过几何用例，
// 不能让「没装宿主依赖」变成红测试。构建机装了 three 时必须真跑。
function loadThree() {
  let directory = dirname(fileURLToPath(import.meta.url))
  for (let depth = 0; depth < 10; depth += 1) {
    for (const candidate of ['ui/node_modules/three/build/three.module.js', 'node_modules/three/build/three.module.js']) {
      const file = join(directory, candidate)
      if (existsSync(file)) return pathToFileURL(file).href
    }
    const parent = resolve(directory, '..')
    if (parent === directory) return undefined
    directory = parent
  }
  return undefined
}

const threeUrl = loadThree()
const THREE = threeUrl ? await import(threeUrl) : undefined
const skip = THREE ? false : '宿主未安装 three（ui/node_modules/three）'

const NO_PARAMS = {
  fill: null, wall: null, partitions: null, bridge: null, scraper: null, blades: null, wheel: null, waterColor: null
}

function document(equipment, pipelines = []) {
  return {
    dsl: 'industrial-scene',
    version: 1,
    name: 'Compile fixture',
    site: { width: 40, depth: 30, grid: true },
    levels: [],
    media: [{ id: 'sewage', name: '污水', color: '#1e88b8' }],
    equipment,
    pipelines
  }
}

const compile = (input) => buildIndustrialScene(THREE, input, { ground: false, grid: false, labels: false })

// 设备组按 id 命名；几何用例都从组里取子网格，不去断言具体三角面数。
const groupOf = (root, id) => root.children.find((child) => child.name === id)

test('filter 编译出滤料层与水面，fill 只改变滤层以上水深', { skip }, () => {
  const base = {
    id: 'f1', type: 'filter', label: '滤池', tag: 'F-1', position: [0, 1.5, 0], rotation: 0,
    size: [8, 3, 6], color: null, params: { ...NO_PARAMS, fill: 0.5, wall: 0.3 },
    ports: [
      { id: 'in', medium: 'sewage', direction: 'in', at: [-4, 0, 0], diameter: 0.3 },
      { id: 'out', medium: 'sewage', direction: 'out', at: [4, 0, 0], diameter: 0.3 }
    ],
    binding: {}
  }
  const dry = compile(document([{ ...base }]))
  const wet = compile(document([{ ...base, params: { ...base.params, fill: 1 } }]))
  const filter = groupOf(dry, 'f1')
  assert.ok(filter, '设备组必须按 id 挂在根节点下')
  assert.equal(filter.userData.type, 'filter')
  assert.equal(filter.userData.ports.length, 2)
  assert.ok(filter.children.length >= 10, '滤池至少要有池体、承托层、滤料、水面、集水槽、布水管与栏杆')

  // 水面是唯一的透明材质体：fill 越大水越深，不能把滤料层一起抬高。
  const waterHeight = (root) => {
    const meshes = groupOf(root, 'f1').children.filter((mesh) => mesh.material?.transparent === true)
    assert.equal(meshes.length, 1, '滤池应当恰好有一块水面')
    return meshes[0].geometry.parameters.height
  }
  const shallow = waterHeight(dry)
  const deep = waterHeight(wet)
  assert.ok(deep > shallow, `fill 增大时水面应升高：${shallow} → ${deep}`)
  // 水面不能超过滤池内高（池深 3 米，滤料占 30%）。
  assert.ok(deep <= 3, `水面高度必须落在池深内，实际 ${deep}`)
})

test('heat-exchanger 编译出壳体、两端封头与四类接管', { skip }, () => {
  const root = compile(document([{
    id: 'h1', type: 'heat-exchanger', label: '换热器', tag: 'E-1', position: [0, 1, 0], rotation: 0,
    size: [2, 2, 1.2], color: null, params: { ...NO_PARAMS },
    ports: [
      { id: 'tube-in', medium: 'sewage', direction: 'in', at: [0, 0.9, 0], diameter: 0.15 },
      { id: 'shell-in', medium: 'sewage', direction: 'in', at: [-1, 0, 0], diameter: 0.15 }
    ],
    binding: {}
  }]))
  const unit = groupOf(root, 'h1')
  assert.ok(unit)
  assert.equal(unit.userData.type, 'heat-exchanger')
  // 两个鞍座 + 壳体 + 两封头 + 两法兰 + 两管程接管 + 两壳程接管。
  assert.ok(unit.children.length >= 10, `换热器部件过少：${unit.children.length}`)
  const cylinders = unit.children.filter((mesh) => mesh.geometry.type === 'CylinderGeometry')
  assert.ok(cylinders.length >= 4, '管程与壳程接管都应是圆柱')
})

test('cooling-tower 编译出集水池、塔身、填料环与风机叶片', { skip }, () => {
  const root = compile(document([{
    id: 'c1', type: 'cooling-tower', label: '冷却塔', tag: 'CT-1', position: [0, 4, 0], rotation: 0,
    size: [6, 8, 6], color: null, params: { ...NO_PARAMS, fill: 0.4 },
    ports: [], binding: {}
  }]))
  const tower = groupOf(root, 'c1')
  assert.ok(tower)
  assert.equal(tower.userData.type, 'cooling-tower')
  assert.ok(tower.children.length >= 10, `冷却塔部件过少：${tower.children.length}`)
  // 五片风机叶片：同一尺寸的扁平方块，按角度均布。
  const blades = tower.children.filter((mesh) => mesh.geometry.type === 'BoxGeometry' && mesh.geometry.parameters.depth < 1)
  assert.ok(blades.length >= 5, '风筒上应有 5 片叶片')
  const water = tower.children.filter((mesh) => mesh.material?.transparent === true)
  assert.equal(water.length, 1, '塔盆应当恰好有一块水面')
})

test('窄池的栏杆不会因为 inset 超出半宽而反向翻到池外', { skip }, () => {
  // depth/2 = 0.3 < inset(0.4)：旧实现的 halfDepth 变负，横杆会翻到池外。
  const root = compile(document([{
    id: 'f2', type: 'filter', label: '窄滤池', tag: '', position: [0, 0.5, 0], rotation: 0,
    size: [8, 1, 0.6], color: null, params: { ...NO_PARAMS, fill: 0.5, wall: 0.1 },
    ports: [], binding: {}
  }]))
  // 栏杆横杆是唯一高度 0.05 的扁条；池壁、底板、滤料层都比它厚。
  const bars = groupOf(root, 'f2').children.filter(
    (mesh) => mesh.geometry.type === 'BoxGeometry' && Math.abs(mesh.geometry.parameters.height - 0.05) < 1e-9
  )
  assert.ok(bars.length > 0, '滤池必须有栏杆横杆')
  for (const bar of bars) {
    assert.ok(Math.abs(bar.position.z) <= 0.3 + 1e-9, `栏杆横杆超出池体：z=${bar.position.z}`)
    assert.ok(Math.abs(bar.position.x) <= 4 + 1e-9, `栏杆横杆超出池体：x=${bar.position.x}`)
  }
})

test('每个设备族都能编译出非空几何组', { skip }, () => {
  // 设备族与构造器必须一一对应：新增类型忘写构造器时这里立刻红。
  const sizes = {
    basin: [8, 3, 6], 'circular-basin': [8, 3, 8], tank: [3, 4, 3], pump: [2, 1.2, 1.2],
    blower: [2.4, 1.8, 1.4], mixer: [1, 3, 1], scraper: [6, 1, 6], motor: [1.6, 0.9, 0.9],
    valve: [1, 1, 1], filter: [8, 3, 6], 'heat-exchanger': [2, 2, 1.2], 'cooling-tower': [6, 8, 6]
  }
  for (const [type, size] of Object.entries(sizes)) {
    const root = compile(document([{
      id: `e-${type}`, type, label: type, tag: '', position: [0, size[1] / 2, 0], rotation: 0,
      size, color: null, params: { ...NO_PARAMS }, ports: [], binding: {}
    }]))
    const group = groupOf(root, `e-${type}`)
    assert.ok(group, `${type} 没有编译出设备组`)
    assert.ok(group.children.length > 0, `${type} 的设备组是空的`)
    assert.equal(group.userData.type, type)
  }
  // 未知类型必须由 DSL 校验拦住，并指出是哪台设备的 type。
  const invalid = document([{
    id: 'x1', type: 'not-a-device', label: '', tag: '', position: [0, 1, 0], rotation: 0,
    size: [1, 1, 1], color: null, params: { ...NO_PARAMS }, ports: [], binding: {}
  }])
  assert.throws(() => buildIndustrialScene(THREE, invalid), (error) => error.code === 'equipment' && error.detail === 'x1.type')
})
