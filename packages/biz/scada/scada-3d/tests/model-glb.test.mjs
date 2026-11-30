import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// 素材能不能在浏览器里画出来，取决于三件事：文件是合法 glTF、几何数据在 BIN 块里、
// 以及 three 的加载器真的解析得动。前两条不依赖任何运行时，第三条需要 three。
//
// 本机与 182 都能跑：three 由宿主提供（ui/node_modules），找不到就跳过第三条，
// 「没装宿主依赖」不该变成红测试（与 compile.test.mjs 同一条约定）。
function loadThree() {
  let directory = dirname(fileURLToPath(import.meta.url))
  for (let depth = 0; depth < 10; depth += 1) {
    for (const candidate of [
      'ui/node_modules/three/build/three.module.js',
      'node_modules/three/build/three.module.js'
    ]) {
      const file = join(directory, candidate)
      if (existsSync(file)) return pathToFileURL(file).href
    }
    const parent = resolve(directory, '..')
    if (parent === directory) break
    directory = parent
  }
  return undefined
}

function loadLoader() {
  let directory = dirname(fileURLToPath(import.meta.url))
  for (let depth = 0; depth < 10; depth += 1) {
    for (const candidate of [
      'ui/node_modules/three/examples/jsm/loaders/GLTFLoader.js',
      'node_modules/three/examples/jsm/loaders/GLTFLoader.js'
    ]) {
      const file = join(directory, candidate)
      if (existsSync(file)) return pathToFileURL(file).href
    }
    const parent = resolve(directory, '..')
    if (parent === directory) break
    directory = parent
  }
  return undefined
}

function findResourceRoot() {
  let directory = fileURLToPath(new URL('.', import.meta.url))
  for (let depth = 0; depth < 10; depth += 1) {
    const candidate = join(directory, 'studio/packages/biz/scada/scada-resource')
    if (existsSync(join(candidate, 'specs/targets.json'))) return candidate
    const parent = resolve(directory, '..')
    if (parent === directory) break
    directory = parent
  }
  throw new Error('找不到素材包')
}

const resourceRoot = findResourceRoot()
const globRoot = join(resourceRoot, 'glb')

function listGlb() {
  const found = []
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const next = join(dir, entry.name)
      const relNext = `${rel}/${entry.name}`
      if (entry.isDirectory()) walk(next, relNext)
      else if (entry.name.toLowerCase().endsWith('.glb')) found.push(relNext)
    }
  }
  walk(globRoot, 'glb')
  return found.sort()
}

const files = listGlb()
const targets = JSON.parse(readFileSync(join(resourceRoot, 'specs/targets.json'), 'utf8')).items
const threeUrl = loadThree()
const loaderUrl = loadLoader()

/** 解析 glTF 容器：魔数、版本、JSON 块与 BIN 块都必须齐。 */
function parseContainer(buffer, where) {
  assert.equal(buffer.subarray(0, 4).toString('latin1'), 'glTF', `${where}: 缺少 glTF 魔数`)
  assert.equal(buffer.readUInt32LE(4), 2, `${where}: 只支持 glTF 2.0`)
  assert.equal(buffer.readUInt32LE(8), buffer.length, `${where}: 头部长度与实际字节不一致`)
  const jsonLength = buffer.readUInt32LE(12)
  assert.equal(buffer.readUInt32LE(16), 0x4e4f534a, `${where}: 第一个块应是 JSON`)
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8').trim())
  let offset = 20 + jsonLength
  let binLength = 0
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32LE(offset)
    const type = buffer.readUInt32LE(offset + 4)
    if (type === 0x004e4942) binLength = length
    offset += 8 + length
  }
  assert.ok(binLength > 0, `${where}: 没有 BIN 块，几何是空的`)
  return json
}

test('素材清单与磁盘一致：登记过的路径都存在，磁盘上的文件也都登记了', () => {
  const declared = targets.filter((item) => item.glb).map((item) => item.glb).sort()
  assert.deepEqual(
    declared,
    files,
    'specs/targets.json 与 glb/ 目录不再一一对应；新增模型要同时更新 targets.json'
  )
  for (const item of targets.filter((entry) => entry.glb)) {
    assert.ok(existsSync(join(resourceRoot, item.glb)), `${item.glb} 在清单里但磁盘上没有`)
    assert.ok(item.name?.length > 0, `${item.glb} 缺少显示名称`)
  }
})

test('每个 GLB 都是合法容器，且几何数据在 BIN 块里', () => {
  for (const file of files) {
    const buffer = readFileSync(join(resourceRoot, file))
    const json = parseContainer(buffer, file)
    assert.ok(json.meshes?.length > 0, `${file}: 没有 mesh`)
    assert.equal(json.extensionsRequired ?? undefined, undefined, `${file}: 依赖了未支持的扩展`)
  }
})

test('素材体量与面数在素材规范的上限内（30–400 KB，三角面不失控）', () => {
  const oversized = []
  const tooDense = []
  for (const file of files) {
    const buffer = readFileSync(join(resourceRoot, file))
    const json = parseContainer(buffer, file)
    let triangles = 0
    for (const mesh of json.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        const indexed = json.accessors?.[primitive.indices]
        const position = json.accessors?.[primitive.attributes?.POSITION]
        const count = indexed?.count ?? position?.count ?? 0
        triangles += count / 3
      }
    }
    const kb = buffer.length / 1024
    if (kb > 400) oversized.push(`${file}=${kb.toFixed(0)}KB`)
    if (triangles > 50000) tooDense.push(`${file}=${Math.round(triangles)}面`)
  }
  assert.deepEqual(oversized, [], '有素材超过 400 KB，按需载入也会明显卡顿')
  assert.deepEqual(tooDense, [], '有素材面数过高，工坊切换会掉帧')
})

const skip = threeUrl && loaderUrl ? false : '宿主未安装 three（ui/node_modules/three）'

test('three 的 GLTFLoader 能真实解析每个素材，且长边落在归一化量级上', { skip }, async () => {
  const THREE = await import(threeUrl)
  const { GLTFLoader } = await import(loaderUrl)
  const loader = new GLTFLoader()
  const failures = []
  for (const file of files) {
    const buffer = readFileSync(join(resourceRoot, file))
    const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    let gltf
    try {
      gltf = await new Promise((resolveParse, rejectParse) =>
        loader.parse(arrayBuffer, '', resolveParse, rejectParse)
      )
    } catch (cause) {
      failures.push(`${file}: ${cause.message}`)
      continue
    }
    const bounds = new THREE.Box3().setFromObject(gltf.scene)
    if (bounds.isEmpty()) {
      failures.push(`${file}: 包围盒为空（没有可见几何）`)
      continue
    }
    const size = bounds.getSize(new THREE.Vector3())
    const longest = Math.max(size.x, size.y, size.z)
    // 规范：长边归一化到 2.0。允许贴地与朝向差异带来的小偏差。
    if (!(longest > 1.6 && longest < 2.4)) failures.push(`${file}: 长边 ${longest.toFixed(2)} 偏离 2.0`)
    if (bounds.min.y < -0.05) failures.push(`${file}: 底面低于 y=0（${bounds.min.y.toFixed(2)}）`)
  }
  assert.deepEqual(failures, [], 'GLTFLoader 解析失败的素材：\n' + failures.join('\n'))
})
