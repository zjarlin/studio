#!/usr/bin/env node
// SVG 源 → 图元 parts：把「人/模型写的标准 SVG」编译成可落库的图元定义，并出图验收。
//
// 为什么需要它：图元库的事实源是 fixture JSON（parts 数组），但人写不出 100 多个部件的
// path。这里让作者只写标准 SVG，编译走画布内核的同一份实现（template/svg-symbol.mjs），
// 再用真实浏览器把 parts 画出来量像素 —— 编译成功不等于画出来了。
//
// 按批次：形状源在 `fixtures/src/batch<N>/<group>.json`，编译产物与联系表落在
// `artifacts/symbols-batch<N>/`。批次号由 `--batch`（默认 3）决定，脚本里不写死某一批。
//
// 用法（仓库根，本机可跑，不装依赖）：
//   node studio/scripts/scada-symbols/compile-symbol-sources.mjs --batch 3 --group machines
//   node studio/scripts/scada-symbols/compile-symbol-sources.mjs --batch 3 --all
// 产物：
//   fixtures/src/batch<N>/<group>.compiled.json   编译后的 parts 定义（供合并脚本消费）
//   artifacts/symbols-batch<N>/<group>.png        4 列联系表（一图看完该组全部图元）
// 退出码：0 全绿 / 1 有编译、校验、重复或像素问题。
import { execFileSync } from 'node:child_process'
import { inflateSync } from 'node:zlib'
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const repoRoot = resolve(studioRoot, '..')

const { svgSymbolParts } = await import(
  resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/template/svg-symbol.mjs')
)
const { validateSymbolDefinition } = await import(
  resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs')
)
const { symbolPalette } = await import(
  resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/theme/canvas-theme.mjs')
)

const FIXTURE_DIR = resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/fixtures')
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

const GROUPS = ['machines', 'vessels', 'valves', 'pipes', 'instruments', 'treatment']

/** 批次号：`--batch N` 或 `--batch=N`，默认 3（批 1 没有 SVG 源，批 2 已上线不再重编）。 */
function readBatchArg() {
  const at = process.argv.indexOf('--batch')
  if (at >= 0 && process.argv[at + 1]) return Number(process.argv[at + 1])
  const inline = process.argv.find((arg) => arg.startsWith('--batch='))
  if (inline) return Number(inline.slice('--batch='.length))
  return 3
}
const BATCH = readBatchArg()
if (!Number.isInteger(BATCH) || BATCH < 2) {
  console.error('--batch 需要一个 ≥2 的整数批次号')
  process.exit(2)
}
const BATCH_LABEL = `batch${BATCH}`
const SOURCE_DIR = resolve(FIXTURE_DIR, `src/${BATCH_LABEL}`)
const ARTIFACT_DIR = resolve(repoRoot, `artifacts/symbols-${BATCH_LABEL}`)
/** 本批的成品夹具（其它批的成品夹具由下面的 existingCodes 一并扫描，用于跨批撞车检测）。 */
const BATCH_FIXTURE = resolve(FIXTURE_DIR, `industrial-symbols-${BATCH_LABEL}.json`)
/** 尺寸与库协议一致；所有内置图元都是 128 见方。 */
const SIZE = 128
/** 单组上限：超过说明这一组该拆，而不是把一张联系表挤到看不清。 */
const MAX_PER_GROUP = 40
/** 像素验收窗：着色面积上下限（标定自现有 254 条，见 --calibrate）。 */
const COVERAGE = [0.055, 0.92]
/**
 * 外框长边 / 短边占画布的最小比例。
 *
 * 标定依据（`--calibrate`，现有 254 条已验收图元实测）：着色面积 min 7.4%、长边 min 56.3%、
 * 短边 min 23.4%（最短的是直管 30px、金属软管 38px）。阈值取在实测下界之外一点，
 * 既能挡住「一个角落的小图标」，又不会把细长管件判红。
 */
const BBOX_MAJOR = 0.5
const BBOX_MINOR = 0.18

const problems = []
const fail = (where, message) => problems.push(`${where}: ${message}`)

const args = process.argv.slice(2)
const all = args.includes('--all')
const calibrate = args.includes('--calibrate')
const picked = GROUPS.filter((group) => args.includes(group))
if (!calibrate && !all && picked.length === 0) {
  console.error('用法：--batch <N> --group <machines|vessels|valves|pipes|instruments|treatment> | --all | --calibrate')
  process.exit(2)
}
const targets = calibrate ? [] : all ? GROUPS : [...new Set(picked)]

/**
 * 已有图元 code（所有**成品**夹具 + 本批其它组的源文件），用于撞车检测。
 *
 * 成品夹具只扫 `industrial-symbols*.json` 里**不属于本批**的那些：
 * 本批的成品夹具是本批六个源文件合并出来的产物，把它算进来会让「重复编译同一组」
 * 把自己判成撞车（源文件的 code 当然出现在自己的产物里）。
 * 组内/组间撞车由下面的源文件扫描兜住，跨批撞车在这里兜住。
 */
function existingCodes(skipGroup) {
  const codes = new Map()
  for (const file of readdirSync(FIXTURE_DIR)) {
    if (!/^industrial-symbols(-batch\d+)?\.json$/.test(file)) continue
    if (resolve(FIXTURE_DIR, file) === BATCH_FIXTURE) continue
    const value = JSON.parse(readFileSync(resolve(FIXTURE_DIR, file), 'utf8'))
    for (const symbol of Array.isArray(value) ? value : value.symbols) codes.set(symbol.code, file)
  }
  for (const group of GROUPS) {
    if (group === skipGroup) continue
    const path = resolve(SOURCE_DIR, `${group}.json`)
    if (!existsSync(path)) continue
    for (const symbol of JSON.parse(readFileSync(path, 'utf8')).symbols) {
      codes.set(symbol.code, `src/${BATCH_LABEL}/${group}.json`)
    }
  }
  return codes
}

// ---------- 编译 ----------

function compileGroup(group) {
  const sourcePath = resolve(SOURCE_DIR, `${group}.json`)
  if (!existsSync(sourcePath)) {
    fail(group, `源文件不存在：${sourcePath}`)
    return null
  }
  const document = JSON.parse(readFileSync(sourcePath, 'utf8'))
  const symbols = document.symbols
  if (!Array.isArray(symbols) || symbols.length === 0) {
    fail(group, 'symbols 为空')
    return null
  }
  if (symbols.length > MAX_PER_GROUP) fail(group, `图元 ${symbols.length} 条，超过单组上限 ${MAX_PER_GROUP}`)
  const taken = existingCodes(group)
  const compiled = []
  for (const symbol of symbols) {
    const where = `${group}/${symbol.code ?? '(无 code)'}`
    if (document.group !== group) fail(where, `文件里的 group=${document.group} 与文件名不一致`)
    if (symbol.category !== group) fail(where, `category=${symbol.category} 与分组 ${group} 不一致（分类必须落在 SYMBOL_CATEGORIES）`)
    if (taken.has(symbol.code)) fail(where, `code 已被 ${taken.get(symbol.code)} 使用`)
    taken.set(symbol.code, `src/${BATCH_LABEL}/${group}.json`)
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(symbol.code ?? '')) {
      fail(where, 'code 必须是 kebab-case 小写字母数字（内置图元全库同一风格）')
    }
    let parsed
    try {
      parsed = svgSymbolParts(symbol.svg, { width: SIZE, height: SIZE })
    } catch (error) {
      fail(where, `SVG 编译失败：${error.message}`)
      continue
    }
    for (const warning of parsed.warnings) fail(where, `SVG 编译警告：${warning}`)
    const definition = {
      code: symbol.code,
      name: symbol.name,
      category: symbol.category,
      width: SIZE,
      height: SIZE,
      ...(symbol.equipmentType ? { equipmentType: symbol.equipmentType } : {}),
      parts: parsed.parts,
      ports: symbol.ports ?? [],
      signals: symbol.signals ?? []
    }
    try {
      validateSymbolDefinition(definition)
    } catch (error) {
      fail(where, `图元协议校验失败：${error.message}`)
      continue
    }
    if (parsed.parts.length < 2) fail(where, `只有 ${parsed.parts.length} 个部件，图元过于简陋`)
    compiled.push({ ...definition, note: symbol.note })
  }
  return compiled
}

// ---------- 出图 ----------

/** 与 SymbolParts.vue 同一条渲染规则：token 取色、text 居中、路径圆角端帽。 */
function partMarkup(parts, colors) {
  const tone = (value) => colors[value ?? 'none'] ?? value ?? 'none'
  return parts
    .map((part) => {
      if (part.text !== undefined) {
        return `<text x="${part.x}" y="${part.y}" font-size="${part.fontSize}" fill="${tone(part.fill)}" text-anchor="middle" font-family="sans-serif">${escapeXml(part.text)}</text>`
      }
      return `<path d="${part.d}" fill="${tone(part.fill)}" stroke="${tone(part.stroke)}" stroke-width="${part.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
    })
    .join('')
}

const escapeXml = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char])

const CELL = 148
const COLS = 4
const PAD = 12
const LABEL_H = 22

/**
 * 联系表的标签宽度兜底：超长名字/code 会溢出格子压到邻居，读图时无法确认「这是哪一条」。
 * 估算超宽就用 `textLength` + `lengthAdjust` 压回格内（文本按字形压缩，不换行、不截断）。
 * `perChar` 是按字体族粗略的字宽/字号比：sans-serif ≈1.0（中文按 1 个字号宽），等宽 ≈0.62。
 */
function fitWidth(text, fontSize, perChar) {
  const max = CELL - 10
  const estimated = [...text].length * fontSize * perChar
  if (estimated <= max) return ''
  return ` textLength="${max}" lengthAdjust="spacingAndGlyphs"`
}

function sheetHtml(symbols) {
  const rows = Math.ceil(symbols.length / COLS)
  const width = COLS * CELL + PAD * 2
  const height = rows * (CELL + LABEL_H) + PAD * 2
  const palette = symbolPalette('idle', 'dark')
  const cells = symbols
    .map((symbol, index) => {
      const col = index % COLS
      const row = Math.floor(index / COLS)
      const x = PAD + col * CELL
      const y = PAD + row * (CELL + LABEL_H)
      return [
        `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL + LABEL_H}" fill="#101820"/>`,
        `<svg x="${x + (CELL - SIZE) / 2}" y="${y + 6}" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">`,
        partMarkup(symbol.parts, palette),
        '</svg>',
        `<text x="${x + CELL / 2}" y="${y + CELL + 8}" font-size="13" fill="#cbd5e1" text-anchor="middle" font-family="sans-serif"${fitWidth(symbol.name, 13, 1)}>${escapeXml(symbol.name)}</text>`,
        `<text x="${x + CELL / 2}" y="${y + CELL + 20}" font-size="9" fill="#64748b" text-anchor="middle" font-family="monospace"${fitWidth(symbol.code, 9, 0.62)}>${escapeXml(symbol.code)}</text>`
      ].join('')
    })
    .join('\n')
  return { html: `<html><body style="margin:0;background:#0b1117">${`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${cells}</svg>`}</body></html>`, width, height }
}

/** 最小 PNG 解码：只支持 Chrome 截图产出的 8-bit RGB/RGBA、非隔行。 */
function decodePng(buffer) {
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

function measurePixels(image, symbols, group) {
  const bg = [0x10, 0x18, 0x20]
  const stats = []
  for (let index = 0; index < symbols.length; index++) {
    const col = index % COLS
    const row = Math.floor(index / COLS)
    const x0 = PAD + col * CELL + (CELL - SIZE) / 2
    const y0 = PAD + row * (CELL + LABEL_H) + 6
    let painted = 0
    let minX = SIZE
    let maxX = -1
    let minY = SIZE
    let maxY = -1
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const at = ((y0 + y) * image.width + (x0 + x)) * image.channels
        const [r, g, b] = [image.pixels[at], image.pixels[at + 1], image.pixels[at + 2]]
        const delta = Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2])
        if (delta <= 24) continue
        painted++
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
    const coverage = painted / (SIZE * SIZE)
    const bbox = maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
    stats.push({ code: symbols[index].code, coverage, bbox })
  }
  return stats
}

/**
 * 像素判定：没有画出来、糊满画布、被裁切一律红。
 *
 * 「主体够不够大」不按固定百分比判：直管、法兰、管帽天生是细长件，用统一阈值会把
 * 合法图元判红。这里只要求「长边铺开、短边有实体」，具体下界由 --calibrate 用现有
 * 254 条已验收图元的实测分布标定（见 CALIBRATION）。
 */
function judgePixels(stats, group) {
  for (const item of stats) {
    const where = `${group}/${item.code}`
    const bbox = item.bbox
    if (!bbox) {
      fail(where, '整格是背景色：图元没有画出来')
      continue
    }
    if (item.coverage < COVERAGE[0]) fail(where, `着色面积 ${(item.coverage * 100).toFixed(1)}% 低于下限，图形太小或只剩细线`)
    if (item.coverage > COVERAGE[1]) fail(where, `着色面积 ${(item.coverage * 100).toFixed(1)}% 高于上限，图形糊满画布`)
    const major = Math.max(bbox.width, bbox.height) / SIZE
    const minor = Math.min(bbox.width, bbox.height) / SIZE
    if (major < BBOX_MAJOR) fail(where, `长边只占 ${(major * 100).toFixed(0)}%，主体没铺开`)
    if (minor < BBOX_MINOR) fail(where, `短边只占 ${(minor * 100).toFixed(0)}%，图形是一条线/一个角落的小图标`)
    if (bbox.x < 2 || bbox.y < 2 || bbox.x + bbox.width > SIZE - 2 || bbox.y + bbox.height > SIZE - 2) {
      fail(where, `外框贴边（x=${bbox.x} y=${bbox.y} w=${bbox.width} h=${bbox.height}），图形被裁切`)
    }
  }
}

function render(group, symbols) {
  if (!existsSync(CHROME) && !process.env.CHROME_PATH) {
    fail(group, `找不到 Chrome：${CHROME}，可用 CHROME_PATH 指定`)
    return null
  }
  mkdirSync(ARTIFACT_DIR, { recursive: true })
  const { html, width, height } = sheetHtml(symbols)
  const workDir = resolve(ARTIFACT_DIR, `tmp-${group}`)
  mkdirSync(workDir, { recursive: true })
  const htmlPath = resolve(workDir, 'sheet.html')
  const pngPath = resolve(ARTIFACT_DIR, `${group}.png`)
  writeFileSync(htmlPath, html)
  execFileSync(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--virtual-time-budget=1500',
      `--screenshot=${pngPath}`,
      `--window-size=${width},${height}`,
      `file://${htmlPath}`
    ],
    { stdio: 'pipe' }
  )
  rmSync(workDir, { recursive: true, force: true })
  const image = decodePng(readFileSync(pngPath))
  if (image.width !== width) fail(group, `截图宽度 ${image.width} 与预期 ${width} 不符，像素坐标会整体错位`)
  const stats = measurePixels(image, symbols, group)
  judgePixels(stats, group)
  return stats
}

/**
 * 标定：把现有 254 条已验收图元过一遍同一套像素统计，打印分布。
 * 阈值必须由「已经上线并被验收过」的图元反推，不能凭直觉定 —— 直管、法兰天生细长。
 */
function calibrateSheet() {
  // 标定样本 = 全部已上线批次的成品夹具（批 1 是裸数组，其余是 {symbols}）。
  const allSymbols = readdirSync(FIXTURE_DIR)
    .filter((file) => /^industrial-symbols(-batch\d+)?\.json$/.test(file))
    .sort()
    .flatMap((file) => {
      const value = JSON.parse(readFileSync(resolve(FIXTURE_DIR, file), 'utf8'))
      return Array.isArray(value) ? value : value.symbols
    })
  mkdirSync(ARTIFACT_DIR, { recursive: true })
  const CHUNK = 20
  const rows = []
  for (let start = 0; start < allSymbols.length; start += CHUNK) {
    const slice = allSymbols.slice(start, start + CHUNK)
    const { html, width, height } = sheetHtml(slice)
    const workDir = resolve(ARTIFACT_DIR, 'tmp-calibrate')
    mkdirSync(workDir, { recursive: true })
    const htmlPath = resolve(workDir, 'sheet.html')
    const pngPath = resolve(ARTIFACT_DIR, 'calibrate.png')
    writeFileSync(htmlPath, html)
    execFileSync(
      CHROME,
      ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
       '--virtual-time-budget=1500', `--screenshot=${pngPath}`, `--window-size=${width},${height}`,
       `file://${htmlPath}`],
      { stdio: 'pipe' }
    )
    const image = decodePng(readFileSync(pngPath))
    rows.push(...measurePixels(image, slice, 'calibrate').map((item) => ({ ...item, category: slice.find((s) => s.code === item.code)?.category })))
    rmSync(workDir, { recursive: true, force: true })
  }
  const pct = (list, q) => {
    const sorted = [...list].sort((a, b) => a - b)
    return sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]
  }
  const cov = rows.map((row) => row.coverage)
  const majors = rows.map((row) => (row.bbox ? Math.max(row.bbox.width, row.bbox.height) / SIZE : 0))
  const minors = rows.map((row) => (row.bbox ? Math.min(row.bbox.width, row.bbox.height) / SIZE : 0))
  console.log(`标定样本 ${rows.length} 条（现有库）`)
  console.log(`  着色面积 min=${pct(cov, 0).toFixed(3)} p1=${pct(cov, 0.01).toFixed(3)} p50=${pct(cov, 0.5).toFixed(3)} max=${pct(cov, 1).toFixed(3)}`)
  console.log(`  长边 min=${pct(majors, 0).toFixed(3)} p1=${pct(majors, 0.01).toFixed(3)}`)
  console.log(`  短边 min=${pct(minors, 0).toFixed(3)} p1=${pct(minors, 0.01).toFixed(3)} p5=${pct(minors, 0.05).toFixed(3)}`)
  const byLine = [...rows].sort((a, b) => (a.bbox ? Math.min(a.bbox.width, a.bbox.height) : 0) - (b.bbox ? Math.min(b.bbox.width, b.bbox.height) : 0)).slice(0, 8)
  console.log('  短边最小的 8 条：' + byLine.map((row) => `${row.code}(${row.bbox ? Math.min(row.bbox.width, row.bbox.height) : 0})`).join(' '))
  const byCov = [...rows].sort((a, b) => a.coverage - b.coverage).slice(0, 8)
  console.log('  着色最少的 8 条：' + byCov.map((row) => `${row.code}(${(row.coverage * 100).toFixed(1)}%)`).join(' '))
  writeFileSync(resolve(ARTIFACT_DIR, 'calibration.json'), JSON.stringify(rows, null, 1) + '\n')
}

// ---------- 主流程 ----------

if (calibrate) {
  calibrateSheet()
  if (problems.length) {
    for (const problem of problems) console.log(`  x ${problem}`)
    process.exit(1)
  }
  process.exit(0)
}

/**
 * 每组各写一份 `<group>.report.json`，再把整批聚合成 `compile-report.json`。
 *
 * 为什么不是直接写一份总账：单组重跑（子代理并行、只改一组）时，直接写总账会把
 * 其它组的结果抹掉，审计脚本随即报「compile-report 部件合计 ≠ fixture」——
 * 那是产物过期，不是图元坏了。按组落盘 + 聚合读目录，单组重跑也能得到完整总账。
 */
const perGroupReports = new Map()
for (const group of targets) {
  const compiled = compileGroup(group)
  if (!compiled || compiled.length === 0) continue
  const stats = render(group, compiled)
  if (!stats) continue
  writeFileSync(
    resolve(SOURCE_DIR, `${group}.compiled.json`),
    JSON.stringify({ batch: BATCH_LABEL, group, symbols: compiled }, null, 1) + '\n'
  )
  const entry = {
    count: compiled.length,
    parts: compiled.reduce((total, symbol) => total + symbol.parts.length, 0),
    pixels: stats
  }
  perGroupReports.set(group, entry)
  mkdirSync(ARTIFACT_DIR, { recursive: true })
  writeFileSync(
    resolve(ARTIFACT_DIR, `${group}.report.json`),
    JSON.stringify({ batch: BATCH_LABEL, group, ...entry }, null, 1) + '\n'
  )
  const worst = stats.reduce((min, item) => (item.coverage < min.coverage ? item : min), stats[0])
  console.log(
    `OK   ${group}: ${compiled.length} 条 / ${entry.parts} 部件 / 最小着色 ${(worst.coverage * 100).toFixed(1)}% (${worst.code}) → artifacts/symbols-${BATCH_LABEL}/${group}.png`
  )
}

mkdirSync(ARTIFACT_DIR, { recursive: true })
// 聚合：读本批目录下全部 `<group>.report.json`（含以前几次单组运行写下的），
// 这样「只重编一组」不会让总账凭空少掉另外五组。
const groups = {}
for (const group of GROUPS) {
  const path = resolve(ARTIFACT_DIR, `${group}.report.json`)
  if (!existsSync(path)) continue
  const entry = JSON.parse(readFileSync(path, 'utf8'))
  groups[group] = { count: entry.count, parts: entry.parts, pixels: entry.pixels }
}
writeFileSync(
  resolve(ARTIFACT_DIR, 'compile-report.json'),
  JSON.stringify({ batch: BATCH_LABEL, groups, at: new Date().toISOString(), problems }, null, 1) + '\n'
)

if (problems.length) {
  console.log(`\n[compile] 失败 ${problems.length} 条：`)
  for (const problem of problems) console.log(`  x ${problem}`)
  process.exit(1)
}
console.log(`\n[compile] 全部通过：${targets.length} 组`)
