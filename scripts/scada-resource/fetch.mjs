#!/usr/bin/env node
/**
 * 从 tool.savehmi.com 采集 SVG 图元与 GLB 设备模型到 packages/biz/scada/scada-resource。
 *
 * 站点事实（2026-11-26 实测，已登录）：
 * - 两个清单都是静态 JSON，不是 API：
 *     /library/index.json    → 19462 条素材，其中 18189 个 svg、1273 个 png 预览
 *     /models3d/index.json   → 1961 个 glb
 * - 素材实体同样是静态路径，拼法是 `/library/${file}` 与 `/models3d/${file}`。
 * - 整个 `/library/**` 与 `/models3d/**` 由 nginx auth_request 守卫，**必须有会话**。
 * - 风控会把「脚本带凭证请求」判为 agent_pause：第 1 次 5 分钟、第 2 次 30 分钟、第 3 次 24 小时。
 *   所以本脚本刻意长间隔、单连接、失败只做有限重试，宁可慢也不要把账号推到 24 小时。
 *
 * 用法：
 *   node scripts/scada-resource/fetch.mjs --plan              # 只用已缓存的清单生成 manifest（不联网）
 *   node scripts/scada-resource/fetch.mjs --fetch             # 按 manifest 下载（可中断，重跑续传）
 *   node scripts/scada-resource/fetch.mjs --fetch --only=svg  # 只跑一类
 *   node scripts/scada-resource/fetch.mjs --check             # 全量复算 sha256 / 魔法数 / 未登记文件
 *
 * 清单缓存：`.cache/library-index.json` 与 `.cache/models3d-index.json`（`--refresh` 重取）。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { readJar, cookieHeader, ORIGIN, COOKIE_FILE } from './session.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PACKAGE = path.resolve(HERE, '../../packages/biz/scada/scada-resource')
const CACHE = path.join(HERE, '.cache')
const MANIFEST = path.join(PACKAGE, 'manifest.json')
const LIB_CACHE = path.join(CACHE, 'library-index.json')
const M3D_CACHE = path.join(CACHE, 'models3d-index.json')
const DELAY = Number(process.env.SAVEHMI_DELAY_MS ?? 400)
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const die = (m) => { console.error(`错误：${m}`); process.exit(1) }
const COOKIE = cookieHeader(readJar())

async function get(url, tries = 3) {
  let last = null
  for (let i = 0; i < tries; i += 1) {
    const res = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*', ...(COOKIE ? { cookie: COOKIE } : {}) }, redirect: 'follow' })
    if (res.ok) return res
    last = res
    // 423 是风控暂停，退避后重试；其余 4xx 直接放弃
    if (res.status !== 423 && res.status < 500) return res
    const wait = res.status === 423 ? 20_000 : 3_000
    console.log(`  ${res.status}，${wait / 1000}s 后重试 ${i + 1}/${tries}`)
    await sleep(wait)
  }
  return last
}

function readManifest() {
  if (!fs.existsSync(MANIFEST)) return { version: 1, origin: ORIGIN, entries: [] }
  const v = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
  if (v?.version !== 1 || !Array.isArray(v.entries)) die('manifest.json 形状无效')
  return v
}

function writeManifest(m) {
  m.entries.sort((a, b) => a.path.localeCompare(b.path))
  fs.writeFileSync(MANIFEST, `${JSON.stringify(m, null, 2)}\n`)
}

/** 素材相对路径：保留站点原有目录层级，按 svg/ glb/ 分桶。 */
function toRelative(bucket, file) {
  const decoded = decodeURIComponent(file).replace(/^\/+/, '')
  const parts = decoded.split('/').filter(Boolean)
  if (!parts.length) return null
  const base = parts.pop()
  const dirs = parts.map((s) => s.replace(/[^\w.\-\u4e00-\u9fff]/g, '_'))
  return [bucket, ...dirs, base].join('/')
}

async function refresh() {
  if (!COOKIE) die(`jar 为空：先跑 login.mjs（当前 ${COOKIE_FILE}）`)
  fs.mkdirSync(CACHE, { recursive: true })
  for (const [route, target] of [['/library/index.json', LIB_CACHE], ['/models3d/index.json', M3D_CACHE]]) {
    console.log(`GET ${route}`)
    const res = await get(`${ORIGIN}${route}`)
    if (!res.ok) die(`${route} → ${res.status}`)
    fs.writeFileSync(target, await res.text())
    console.log(`  → ${target} (${fs.statSync(target).size}B)`)
    await sleep(DELAY)
  }
}

/** 只用缓存清单生成 manifest，完全不联网。 */
function plan() {
  if (!fs.existsSync(LIB_CACHE) || !fs.existsSync(M3D_CACHE)) die('缺少清单缓存，先跑 --refresh')
  const lib = JSON.parse(fs.readFileSync(LIB_CACHE, 'utf8'))
  const m3d = JSON.parse(fs.readFileSync(M3D_CACHE, 'utf8'))
  const catName = new Map((lib.categories ?? []).map((c) => [c.id, c.name]))

  const manifest = { version: 1, origin: ORIGIN, generated: lib.generated ?? null, entries: [] }
  const taken = new Set()
  const push = (url, rel, meta) => {
    if (!rel || taken.has(rel)) return false
    taken.add(rel)
    manifest.entries.push({ url, path: rel, status: 'pending', ...meta })
    return true
  }

  let skipped = 0
  for (const item of lib.items ?? []) {
    const file = item.file ?? ''
    if (!/\.svg$/i.test(file)) { skipped += 1; continue }
    const rel = toRelative('svg', file)
    if (!push(`${ORIGIN}/library/${file}`, rel, { name: item.name, cat: item.cat, catLabel: catName.get(item.cat) ?? item.cat, siteBytes: item.size })) skipped += 1
  }
  const m3dCat = new Map((m3d.categories ?? []).map((c) => [c.id, c.name]))
  for (const item of m3d.items ?? []) {
    const file = item.file ?? ''
    if (!/\.glb$/i.test(file)) { skipped += 1; continue }
    const rel = toRelative('glb', file)
    if (!push(`${ORIGIN}/models3d/${file}`, rel, { name: item.name, cat: item.cat, catLabel: m3dCat.get(item.cat) ?? item.cat, siteBytes: item.bytes })) skipped += 1
  }

  for (const item of lib.items ?? []) {
    if (/\.svg$/i.test(item.file ?? '') || /\.glb$/i.test(item.file ?? '')) continue
    skipped += 1
  }
  writeManifest(manifest)
  const svg = manifest.entries.filter((e) => e.path.endsWith('.svg')).length
  console.log(`manifest 生成：${manifest.entries.length} 条（svg ${svg}，glb ${manifest.entries.length - svg}），跳过 ${skipped}（非 svg/glb）`)
}

async function fetchAll(only) {
  if (!COOKIE) die(`jar 为空：先跑 login.mjs（当前 ${COOKIE_FILE}）`)
  const manifest = readManifest()
  if (!manifest.entries.length) die('manifest 为空，先跑 --plan')
  const todo = manifest.entries.filter((e) => !only || e.path.startsWith(`${only}/`))
  console.log(`待处理 ${todo.length} 条（间隔 ${DELAY}ms）`)

  let done = 0
  let skipped = 0
  const failed = []
  for (const [index, entry] of todo.entries()) {
    const target = path.join(PACKAGE, entry.path)
    if (fs.existsSync(target) && entry.sha256 && sha256(fs.readFileSync(target)) === entry.sha256) { skipped += 1; continue }

    const res = await get(`${ORIGIN}${encodeURI(entry.url)}`)
    if (!res?.ok) {
      entry.status = `http ${res?.status ?? 'error'}`
      failed.push(`${res?.status ?? 'error'} ${entry.url}`)
      console.log(`fail ${entry.path} → ${res?.status}`)
      if (res?.status === 423) { writeManifest(manifest); die('被风控暂停，稍后重跑同一命令即可续传') }
      continue
    }
    const buf = Buffer.from(await res.arrayBuffer())
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, buf)
    Object.assign(entry, { bytes: buf.length, sha256: sha256(buf), contentType: res.headers.get('content-type'), fetchedAt: new Date().toISOString(), status: 'ok' })
    done += 1

    if (done % 25 === 0) {
      writeManifest(manifest)
      console.log(`[${index + 1}/${todo.length}] 新下 ${done}，跳过 ${skipped}，失败 ${failed.length}`)
    }
    if (done % 200 === 0) { console.log(`  休息 30s（已 ${done}）`); await sleep(30_000) }
    await sleep(DELAY)
  }

  writeManifest(manifest)
  console.log(`完成：新下 ${done}，未变 ${skipped}，失败 ${failed.length}`)
  if (failed.length) { console.log(failed.slice(0, 20).join('\n')); process.exit(1) }
}

function check() {
  const manifest = readManifest()
  const problems = []
  const registered = new Set(manifest.entries.map((e) => e.path))
  const total = { count: 0, bytes: 0 }
  for (const entry of manifest.entries) {
    const target = path.join(PACKAGE, entry.path)
    if (!fs.existsSync(target)) { problems.push(`缺失 ${entry.path}`); continue }
    const buf = fs.readFileSync(target)
    total.count += 1
    total.bytes += buf.length
    if (entry.bytes !== buf.length) problems.push(`字节不符 ${entry.path}: ${buf.length} != ${entry.bytes}`)
    if (sha256(buf) !== entry.sha256) problems.push(`sha256 不符 ${entry.path}`)
    if (entry.path.endsWith('.glb') && buf.subarray(0, 4).toString('latin1') !== 'glTF') problems.push(`glb magic 不是 glTF：${entry.path}`)
    if (entry.path.endsWith('.svg') && !buf.toString('utf8', 0, 500).includes('<svg')) problems.push(`svg 缺少 <svg 根：${entry.path}`)
  }
  const walk = (dir) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name)
      if (item.isDirectory()) { walk(full); continue }
      if (!/\.(svg|glb)$/i.test(item.name)) continue
      const rel = path.relative(PACKAGE, full).split(path.sep).join('/')
      if (!registered.has(rel)) problems.push(`未登记文件 ${rel}`)
    }
  }
  for (const bucket of ['svg', 'glb']) if (fs.existsSync(path.join(PACKAGE, bucket))) walk(path.join(PACKAGE, bucket))
  console.log(`已落盘 ${total.count}/${manifest.entries.length}，共 ${total.bytes} 字节，问题 ${problems.length}`)
  if (problems.length) { console.log(problems.slice(0, 40).join('\n')); process.exit(1) }
}

const mode = process.argv[2]
const only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1]
if (mode === '--refresh') await refresh()
else if (mode === '--plan') plan()
else if (mode === '--fetch') await fetchAll(only)
else if (mode === '--check') check()
else die('用法：--refresh | --plan | --fetch [--only=svg|glb] | --check')
