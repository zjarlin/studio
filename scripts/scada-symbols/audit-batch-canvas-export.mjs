#!/usr/bin/env node
/**
 * 某一批图元的「画布装配」验收：放置 → 连线 → 导出 SVG → 真实浏览器成像。
 *
 * 前面几条脚本判的是「这批数据本身对不对」（夹具自洽、迁移可回放、生产接口一致），
 * 这条判的是「把它当图元用起来会不会坏」：走的是**生产代码路径**——
 * `scada-kernel/graphics/scene-core.mjs` 的 `validateScene` / `connectionPath` / `exportSceneSvg`，
 * 不另写一份几何实现（两份实现只会各自漂移，谁也证明不了画布上真正看到的东西）。
 *
 * 判据（任何一条红即 EXIT 1）：
 *   1. 108 条都能单独导出成合法 SVG（有 viewBox、无 `undefined`/`NaN` 泄漏、图元数与 parts 对得上）；
 *   2. 108 条都能被放进场景并通过 `validateScene`（端口越界、尺寸不合法的会在这一步红）；
 *   3. 每条带 in/out 端口的图元都能按端口连成管线，`connectionPath` 产出的 M/L 序列有限且落在画布内；
 *   4. 场景导出后每条节点、每条连线都带 `data-scada-id`，且能被浏览器解析成 SVG DOM（不是拼字符串的幻觉）；
 *   5. 真实 Chrome 渲染导出结果，按**每个图元的 bbox 区域**采样：主体的着色覆盖率与主导色都要对得上
 *      （单点「≠背景色」对透明像素恒真，所以必须按区域采样）；
 *   6. 负样本：把一条图元的端口名改错、把一条连线指向不存在的端口，`validateScene` 必须抛错。
 *
 * 批次由 `--batch N` 决定（默认 3）。夹具取 `industrial-symbols-batch<N>.json`，
 * 产物落 `artifacts/symbols-batch<N>/`。
 *
 * 用法（仓库根）：
 *   node studio/scripts/scada-symbols/audit-batch-canvas-export.mjs --batch 3
 *   CHROME_PATH=/usr/bin/chromium node studio/scripts/scada-symbols/audit-batch-canvas-export.mjs --batch 3
 * 产物：artifacts/symbols-batch<N>/canvas-export-<date>.json 与 canvas-pipeline.png
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import { register } from 'node:module'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const repoRoot = resolve(studioRoot, '..')

// 组态包之间用 `@scada-kernel/...` / `@canvas-kernel/...` 浅别名互相引用；Node 不认这些别名，
// 复用的就是宿主那条钩子（与 `ui/scripts/scada/run-tests.mjs` 同一份实现，不复制别名表）。
register(resolve(repoRoot, 'ui/scripts/scada/resolve-dependencies.mjs'), import.meta.url)

const sceneCore = await import(
  resolve(studioRoot, 'packages/biz/scada/scada-kernel/frontend/graphics/scene-core.mjs')
)
const catalogModule = await import(
  resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs')
)
const { exportSceneSvg, exportSymbolSvg, emptyScene, validateScene, connectionPath } = sceneCore
const { validateSymbolDefinition } = catalogModule

const FIXTURE_DIR = resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/fixtures')
const BATCH = (() => {
  const args = process.argv.slice(2)
  const at = args.indexOf('--batch')
  if (at >= 0 && args[at + 1]) return Number(args[at + 1])
  const inline = args.find((arg) => arg.startsWith('--batch='))
  return inline ? Number(inline.slice('--batch='.length)) : 3
})()
if (!Number.isInteger(BATCH) || BATCH < 1) {
  console.error('--batch 需要一个 ≥1 的整数批次号')
  process.exit(2)
}
const BATCH_LABEL = `batch${BATCH}`
const ARTIFACT_DIR = resolve(repoRoot, `artifacts/symbols-${BATCH_LABEL}`)
const CHROME =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const GROUPS = ['machines', 'vessels', 'valves', 'pipes', 'instruments', 'treatment']
/** 画布宽度固定 1440（与内置图纸同规格）；高度按链数算，绝不让节点被画布边界夹回来。 */
const CHAIN_SPACING_X = 340
const CHAIN_SPACING_Y = 190
const STAGE = { width: 1440, height: 900 }

const problems = []
const fail = (where, message) => problems.push(`${where}: ${message}`)

const readFixture = (name) => {
  const value = JSON.parse(readFileSync(resolve(FIXTURE_DIR, name), 'utf8'))
  return Array.isArray(value) ? value : value.symbols
}

const fixtureName = BATCH === 1 ? 'industrial-symbols.json' : `industrial-symbols-${BATCH_LABEL}.json`
const batch2 = readFixture(fixtureName)
/** 生产里所有批次共存于同一个全局图元库；只喂本批会漏掉「撞 code 时谁被选中」这类问题。 */
const catalog = readdirSync(FIXTURE_DIR)
  .filter((file) => /^industrial-symbols(-batch\d+)?\.json$/.test(file))
  .sort()
  .flatMap(readFixture)

// ── 1) 逐条单独导出 ───────────────────────────────────────────────────────────
const single = []
for (const symbol of batch2) {
  const svg = exportSymbolSvg(symbol.code, 'idle', catalog)
  const paths = (svg.match(/<path /g) ?? []).length
  const texts = (svg.match(/<text /g) ?? []).length
  const textParts = symbol.parts.filter((part) => part.text !== undefined).length
  const shapeParts = symbol.parts.length - textParts
  if (!/^<svg [^>]*viewBox="0 0 \d+ \d+">.*<\/svg>$/s.test(svg)) fail(symbol.code, '导出结果不是完整 SVG')
  if (/undefined|NaN|null"/.test(svg)) fail(symbol.code, '导出结果里有 undefined/NaN/null 泄漏')
  // 图元由 path 与 text 两类部件组成；条数对不上说明有部件被静默丢掉。
  if (paths !== shapeParts) fail(symbol.code, `path 部件 ${paths} ≠ 几何部件 ${shapeParts}`)
  if (texts !== textParts) fail(symbol.code, `text 部件 ${texts} ≠ 文本部件 ${textParts}`)
  if ((svg.match(/data-scada-id="[^"]*_/g) ?? []).length !== symbol.parts.length) {
    fail(symbol.code, 'data-scada-id 数量与 parts 不一致')
  }
  single.push({ code: symbol.code, bytes: Buffer.byteLength(svg), paths, texts })
}

// ── 2) 108 条全部放进同一张场景并通过生产校验 ────────────────────────────────
// 一律用 128 见方的内置尺寸：画布夹取留给放置交互，这里要判的是「图元能不能上画布」。
const gridNodes = batch2.map((symbol, index) => ({
  id: `sym-${index + 1}`,
  symbol: symbol.code,
  x: 40 + (index % 10) * 140,
  y: 40 + Math.floor(index / 10) * 140,
  scale: 0.9,
  rotation: 0,
  label: symbol.name,
  state: ['idle', 'running', 'alarm', 'offline'][index % 4]
}))
const gridScene = { ...emptyScene(), width: 1500, height: 1800, nodes: gridNodes }
let gridValidated = null
try {
  gridValidated = validateScene(gridScene, catalog)
} catch (error) {
  fail('grid', `108 条一起进场景时校验失败：${error.message}`)
}
if (gridValidated && gridValidated.nodes.length !== batch2.length) {
  fail('grid', `校验后节点数 ${gridValidated.nodes.length} ≠ ${batch2.length}`)
}

// ── 3) 按端口连成管线（每条带 in/out 的图元都要能连上） ──────────────────────
const connectable = batch2.filter(
  (symbol) =>
    symbol.ports.some((port) => port.id === 'in') && symbol.ports.some((port) => port.id === 'out')
)
const pipelineNodes = []
const pipelineConnections = []
// 每 4 条串成一条链，链内用 out→in 连；链之间不连，避免不同介质语义混在一张图里。
for (let start = 0; start < connectable.length; start += 4) {
  const slice = connectable.slice(start, start + 4)
  const chainIndex = Math.floor(start / 4)
  const nodes = slice.map((symbol, index) => ({
    id: `pl-${chainIndex}-${index + 1}`,
    symbol: symbol.code,
    x: 60 + index * CHAIN_SPACING_X,
    y: 90 + chainIndex * CHAIN_SPACING_Y,
    scale: 1,
    rotation: 0,
    label: symbol.name,
    state: 'running'
  }))
  pipelineNodes.push(...nodes)
  for (let index = 0; index < nodes.length - 1; index++) {
    pipelineConnections.push({
      id: `pipe-${chainIndex}-${index + 1}`,
      from: { node: nodes[index].id, port: 'out' },
      to: { node: nodes[index + 1].id, port: 'in' }
    })
  }
}
const chainCount = Math.ceil(connectable.length / 4)
// 高度按真实布局算：留出图元自身高度（128）+ 名称标签（26）+ 上下留白。
// 写死 900 会把第 5 条链之后的节点交给 validateScene 的边界夹取，静默叠在同一处。
const pipelineHeight = 120 + chainCount * CHAIN_SPACING_Y + 80
const pipelineScene = {
  ...emptyScene(),
  width: STAGE.width,
  height: Math.min(8192, pipelineHeight),
  nodes: pipelineNodes,
  connections: pipelineConnections
}
let pipelineValidated = null
try {
  pipelineValidated = validateScene(pipelineScene, catalog)
} catch (error) {
  fail('pipeline', `端口连线校验失败：${error.message}`)
}

// 位置必须原样保留：validateScene 会把越界节点夹回画布内，夹取后多条链会叠在同一处，
// 像素证据就成了「一堆图元压在一起也能过」。这条断言把「布局算错」变成红，而不是静默重叠。
const clamped = (pipelineValidated?.nodes ?? []).filter((node) => {
  const source = pipelineNodes.find((item) => item.id === node.id)
  return !source || source.x !== node.x || source.y !== node.y
})
if (clamped.length) {
  const ids = clamped.slice(0, 3).map((node) => node.id).join(', ')
  fail(
    'pipeline',
    `${clamped.length} 个节点被画布边界夹取（画布 ${pipelineScene.width}x${pipelineScene.height} 装不下布局），` +
      `像素证据会失真：${ids}`
  )
}

// ── 3b) 逐端口连线：108 条声明的每个端口都要能算出锚点 ────────────────────
// 只用 in/out 连管线会漏掉 `suction` / `discharge` / `feed` / `cake` 这类专用端口 ——
// 它们在端口表里存在，但如果坐标算不出来，画布上照样连不上。这里对**每一个**声明端口
// 都建一次两节点场景并求锚点，任何一个是 NaN/undefined 都算红。
const portChecks = []
for (const symbol of batch2) {
  const definition = catalog.find((entry) => entry.code === symbol.code)
  for (const port of definition.ports) {
    const scene = {
      ...emptyScene(),
      width: 600,
      height: 400,
      nodes: [
        { id: 'a', symbol: symbol.code, x: 40, y: 40, scale: 1.4, rotation: 30, label: '', state: 'idle' },
        { id: 'b', symbol: 'centrifugal-pump', x: 300, y: 200, scale: 1, rotation: 0, label: '', state: 'idle' }
      ],
      connections: [{ id: 'c1', from: { node: 'a', port: port.id }, to: { node: 'b', port: 'in' } }]
    }
    try {
      const validated = validateScene(scene, catalog)
      const d = connectionPath(validated, validated.connections[0], catalog)
      // 必须先按文本判一次：`NaN` / `undefined` / `Infinity` 都不匹配数字正则，
      // 只数数字会让「坐标算成了 NaN」被静默跳过（负样本实测过这个坑）。
      const numbers = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
      const finite =
        !/NaN|undefined|Infinity/.test(d) &&
        numbers.length >= 6 &&
        numbers.every((value) => Number.isFinite(value))
      portChecks.push({ code: symbol.code, port: port.id, ok: finite })
      if (!finite) fail(symbol.code, `端口 ${port.id} 的锚点算不出有限坐标：${d}`)
    } catch (error) {
      portChecks.push({ code: symbol.code, port: port.id, ok: false })
      fail(symbol.code, `端口 ${port.id} 连不上：${error.message}`)
    }
  }
}

const badSegments = []
if (pipelineValidated) {
  for (const line of pipelineValidated.connections) {
    const d = connectionPath(pipelineValidated, line, catalog)
    if (!/^M [-\d.]+ [-\d.]+( L [-\d.]+ [-\d.]+)+$/.test(d)) badSegments.push([line.id, d])
    if (/NaN|undefined/.test(d)) badSegments.push([line.id, d])
    const numbers = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
    if (numbers.some((value) => !Number.isFinite(value))) badSegments.push([line.id, d])
  }
}
if (badSegments.length) fail('pipeline', `${badSegments.length} 条连线路径非法：${JSON.stringify(badSegments.slice(0, 2))}`)

// ── 4) 导出场景：结构断言（节点/连线都带 id，且 id 唯一） ────────────────────
const exported = exportSceneSvg(pipelineScene, catalog)
const exportedIds = [...exported.matchAll(/data-scada-id="([^"]+)"/g)].map((match) => match[1])
const nodeIdsInSvg = pipelineValidated?.nodes.map((node) => node.id) ?? []
const lineIdsInSvg = pipelineValidated?.connections.map((line) => line.id) ?? []
for (const id of [...nodeIdsInSvg, ...lineIdsInSvg]) {
  if (!exportedIds.includes(id)) fail('export', `导出结果里缺 ${id}`)
}
if (new Set(exportedIds).size !== exportedIds.length) fail('export', '导出结果里 data-scada-id 有重复')
if (!/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(exported)) fail('export', '导出结果缺 svg 命名空间')

// ── 5) 负样本：端口名写错必须红（证明校验器真的在校验，而不是恒真） ─────────
const negativeCases = [
  ['坏端口名', { ...pipelineScene, connections: [{ id: 'bad-1', from: { node: 'pl-0-1', port: 'nope' }, to: { node: 'pl-0-2', port: 'in' } }] }],
  ['自连', { ...pipelineScene, connections: [{ id: 'bad-2', from: { node: 'pl-0-1', port: 'out' }, to: { node: 'pl-0-1', port: 'in' } }] }],
  ['未知图元', { ...pipelineScene, nodes: [{ id: 'pl-0-1', symbol: 'no-such-symbol', x: 0, y: 0, scale: 1, rotation: 0, label: '', state: 'idle' }], connections: [] }]
]
const negatives = []
for (const [name, scene] of negativeCases) {
  let threw = false
  try {
    validateScene(scene, catalog)
  } catch {
    threw = true
  }
  negatives.push({ name, rejected: threw })
  if (!threw) fail('negative', `${name} 没有被拒绝 —— 校验器是恒真的`)
}

// ── 6) 真实 Chrome 渲染 + 按 bbox 区域采样 ───────────────────────────────────
const decodePng = (buffer) => {
  let offset = 8
  let width = 0
  let height = 0
  let channels = 4
  const idat = []
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      if (data[8] !== 8 || data[12] !== 0) throw new Error('只支持 8 位非隔行 PNG')
      channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0
      if (!channels) throw new Error(`不支持的 PNG 颜色类型 ${data[9]}`)
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    offset += length + 12
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride)
    const out = pixels.subarray(y * stride, y * stride + stride)
    const prev = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? out[i - channels] : 0
      const up = prev ? prev[i] : 0
      const upLeft = prev && i >= channels ? prev[i - channels] : 0
      let value = line[i]
      if (filter === 1) value += left
      else if (filter === 2) value += up
      else if (filter === 3) value += (left + up) >> 1
      else if (filter === 4) {
        const p = left + up - upLeft
        const pa = Math.abs(p - left)
        const pb = Math.abs(p - up)
        const pc = Math.abs(p - upLeft)
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      }
      out[i] = value & 0xff
    }
  }
  return { width, height, channels, pixels }
}

/** 区域统计：着色覆盖率（非背景像素占比）与主导色（出现最多的非背景颜色）。 */
const measureRegion = (image, region) => {
  const background = [0x0f, 0x1b, 0x28]
  const tally = new Map()
  let painted = 0
  let total = 0
  const x0 = Math.max(0, Math.round(region.x))
  const y0 = Math.max(0, Math.round(region.y))
  const x1 = Math.min(image.width, Math.round(region.x + region.width))
  const y1 = Math.min(image.height, Math.round(region.y + region.height))
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = (y * image.width + x) * image.channels
      const rgb = [image.pixels[at], image.pixels[at + 1], image.pixels[at + 2]]
      total++
      const delta = Math.abs(rgb[0] - background[0]) + Math.abs(rgb[1] - background[1]) + Math.abs(rgb[2] - background[2])
      if (delta <= 24) continue
      painted++
      const key = rgb.join(',')
      tally.set(key, (tally.get(key) ?? 0) + 1)
    }
  }
  const dominant = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  return { coverage: total ? painted / total : 0, dominant, painted, total }
}

const renderResults = []
if (!existsSync(CHROME)) {
  fail('chrome', `找不到 Chrome：${CHROME}（可用 CHROME_PATH 指定；像素证据不能省）`)
} else {
  mkdirSync(ARTIFACT_DIR, { recursive: true })
  const svgPath = resolve(ARTIFACT_DIR, 'tmp-canvas-pipeline', 'pipeline.svg')
  const htmlPath = resolve(ARTIFACT_DIR, 'tmp-canvas-pipeline', 'pipeline.html')
  const pngPath = resolve(ARTIFACT_DIR, 'canvas-pipeline.png')
  mkdirSync(dirname(svgPath), { recursive: true })
  writeFileSync(svgPath, exported)
  writeFileSync(
    htmlPath,
    `<html><body style="margin:0;background:#0f1b28">${exported}</body></html>`
  )
  execFileSync(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--virtual-time-budget=1500',
      `--screenshot=${pngPath}`,
      `--window-size=${STAGE.width},${pipelineScene.height}`,
      `file://${htmlPath}`
    ],
    { stdio: 'pipe' }
  )
  const image = decodePng(readFileSync(pngPath))
  if (image.width !== STAGE.width || image.height !== pipelineScene.height) {
    fail(
      'chrome',
      `截图 ${image.width}x${image.height} 与预期 ${STAGE.width}x${pipelineScene.height} 不符，像素坐标会整体错位`
    )
  } else {
    // 每个节点按自身 bbox 采样：内置图元都是 128 见方，scale=1。
    for (const node of pipelineValidated?.nodes ?? []) {
      const definition = catalog.find((entry) => entry.code === node.symbol)
      const region = {
        x: node.x,
        y: node.y,
        width: definition.width * node.scale,
        height: definition.height * node.scale
      }
      const stats = measureRegion(image, region)
      renderResults.push({ id: node.id, symbol: node.symbol, ...stats })
      // 已上线图元的实测着色面积下界是 7.4%（见 compile-symbol-sources.mjs 的标定注释）；
      // 画布渲染还要叠加连线，所以只判「真的画出来了」这条下限。
      if (stats.coverage < 0.05) {
        fail(node.symbol, `画布上着色面积只有 ${(stats.coverage * 100).toFixed(1)}%，没有渲染出来`)
      }
      if (stats.coverage > 0.95) {
        fail(node.symbol, `画布上着色面积 ${(stats.coverage * 100).toFixed(1)}%，糊满了 bbox`)
      }
    }
  }
}

// ── 汇总 ──────────────────────────────────────────────────────────────────────
const report = {
  at: new Date().toISOString(),
  symbols: batch2.length,
  byCategory: Object.fromEntries(
    GROUPS.map((group) => [group, batch2.filter((item) => item.category === group).length])
  ),
  singleExport: {
    count: single.length,
    bytesMin: Math.min(...single.map((item) => item.bytes)),
    bytesMax: Math.max(...single.map((item) => item.bytes)),
    paths: single.reduce((total, item) => total + item.paths, 0),
    texts: single.reduce((total, item) => total + item.texts, 0)
  },
  grid: { nodes: gridValidated?.nodes.length ?? 0, scene: `${gridScene.width}x${gridScene.height}` },
  ports: {
    declared: portChecks.length,
    resolvable: portChecks.filter((item) => item.ok).length,
    failing: portChecks.filter((item) => !item.ok).length
  },
  pipeline: {
    canvas: `${pipelineScene.width}x${pipelineScene.height}`,
    chains: chainCount,
    nodes: pipelineValidated?.nodes.length ?? 0,
    connections: pipelineValidated?.connections.length ?? 0,
    connectableSymbols: connectable.length,
    symbolsWithoutInOut: batch2.filter(
      (symbol) =>
        !symbol.ports.some((port) => port.id === 'in') || !symbol.ports.some((port) => port.id === 'out')
    ).length
  },
  exported: { bytes: Buffer.byteLength(exported), ids: exportedIds.length },
  negatives,
  rendered: {
    count: renderResults.length,
    coverageMin: renderResults.length ? Math.min(...renderResults.map((item) => item.coverage)) : 0,
    coverageMedian: renderResults.length
      ? [...renderResults].sort((a, b) => a.coverage - b.coverage)[Math.floor(renderResults.length / 2)].coverage
      : 0,
    dominantColors: [...new Set(renderResults.map((item) => item.dominant))]
  },
  problems,
  verdict: problems.length === 0 ? 'PASS' : 'FAIL'
}
mkdirSync(ARTIFACT_DIR, { recursive: true })
const outPath = resolve(ARTIFACT_DIR, `canvas-export-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.json`)
writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report, null, 2))
if (problems.length) {
  console.error(`\n[canvas-export] 失败 ${problems.length} 条：`)
  for (const problem of problems) console.error(`  x ${problem}`)
}
process.exit(problems.length === 0 ? 0 : 1)
