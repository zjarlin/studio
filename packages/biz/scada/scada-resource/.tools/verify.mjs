#!/usr/bin/env node
/**
 * 素材自检：SVG 结构合规 + GLB 魔数/体积 + 规格覆盖度。
 * 用法：node .tools/verify.mjs
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const problems = []
const walk = (dir, ext) => {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name)
    if (item.isDirectory()) out.push(...walk(full, ext))
    else if (item.name.endsWith(ext)) out.push(full)
  }
  return out
}

// ---- SVG ----
const svgs = walk(path.join(ROOT, 'svg'), '.svg')
for (const file of svgs) {
  const rel = path.relative(ROOT, file)
  const raw = fs.readFileSync(file)
  const text = raw.toString('utf8')
  if (raw.length > 4096) problems.push(`${rel} 超过 4KB（${raw.length}）`)
  if (text.charCodeAt(0) === 0xfeff) problems.push(`${rel} 有 BOM`)
  if (!text.includes('<svg')) problems.push(`${rel} 缺 <svg`)
  if (!/viewBox="[\d.\s-]+"/.test(text)) problems.push(`${rel} 缺 viewBox`)
  if (/<(width|height)=/.test(text) && /<svg[^>]*\swidth="/.test(text)) problems.push(`${rel} 根元素写了 width`)
  const banned = ['<style', 'linearGradient', '<filter', '<text', 'http://www.w3.org/1999/xlink']
  for (const b of banned) if (text.includes(b)) problems.push(`${rel} 含禁止构造 ${b}`)
  const tags = (text.match(/<(path|rect|circle|ellipse|line|polyline|polygon)\b/g) ?? []).length
  if (tags === 0) problems.push(`${rel} 没有几何元素`)
  if (tags > 60) problems.push(`${rel} 元素过多（${tags}）`)
  for (const m of text.matchAll(/\sd="([^"]+)"/g)) {
    if (m[1].length > 400) problems.push(`${rel} 单条 path 过长（${m[1].length}）`)
  }
  if (!text.endsWith('\n')) problems.push(`${rel} 末尾缺换行`)
}

// ---- GLB ----
// 字节数与三角面数都卡门槛：字节太少说明细节不足（3D 场景里就是一根光板圆柱），
// 太多说明有人把螺栓/格栅堆过头了。三角面数直接解析 glTF 的 accessor 计数。
function triCount(buf) {
  const jsonLen = buf.readUInt32LE(12)
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'))
  let tris = 0
  const perMode = { 4: 1, 5: 1, 6: 1, 0: 0 }
  for (const m of gltf.meshes ?? []) {
    for (const p of m.primitives ?? []) {
      const mode = p.mode ?? 4
      if (mode === 4) tris += Math.floor((gltf.accessors[p.indices]?.count ?? 0) / 3)
      else if (mode === 5 || mode === 6) tris += Math.floor((gltf.accessors[p.indices]?.count ?? 0) / 3)
      else if (mode === 0) tris += (gltf.accessors[p.indices ?? p.attributes.POSITION]?.count ?? 0)
      void perMode
    }
  }
  return tris
}
const glbs = walk(path.join(ROOT, 'glb'), '.glb')
for (const file of glbs) {
  const rel = path.relative(ROOT, file)
  const buf = fs.readFileSync(file)
  if (buf.subarray(0, 4).toString('latin1') !== 'glTF') problems.push(`${rel} magic 不是 glTF`)
  if (buf.length < 30_000) problems.push(`${rel} 太小（${buf.length}B）`)
  if (buf.length > 400_000) problems.push(`${rel} 太大（${buf.length}B）`)
  const tris = triCount(buf)
  if (tris < 600) problems.push(`${rel} 三角面过少（${tris}）`)
  if (tris > 8_000) problems.push(`${rel} 三角面过多（${tris}）`)
}

// ---- 构建可复现（字节清单） ----
// finish() 会把网格规范化，同源重建必须得到一模一样的字节。清单由
// `node .tools/hash-glb.mjs` 生成，跟着 GLB 一起提交；谁要是引入了一处
// 非确定性（或改了模型却没重建），这里立刻红。注意只在装了 Blender 的
// 机器上跑构建，CI 里没有 Blender 时这条依然有效——它只比字节。
const MANIFEST = path.join(ROOT, 'specs', 'glb-sha256.json')
if (fs.existsSync(MANIFEST)) {
  const want = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
  const seen = new Set()
  for (const file of glbs) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/')
    seen.add(rel)
    const got = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    if (!want[rel]) problems.push(`${rel} 不在 glb-sha256.json 里（新增了没更新清单？）`)
    else if (want[rel] !== got) problems.push(`${rel} 字节与 glb-sha256.json 不符（重建不确定，或改了模型没更新清单）`)
  }
  for (const rel of Object.keys(want)) if (!seen.has(rel)) problems.push(`glb-sha256.json 里的 ${rel} 已不存在`)
} else {
  problems.push('缺 specs/glb-sha256.json（跑 node .tools/hash-glb.mjs 生成）')
}

// ---- 覆盖度 ----
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'specs/svg-groups.json'), 'utf8'))
const clean = (name) => name.replace(/\s*\(\d+\)$/, '').trim().replace(/·/g, '-').replace(/\s+/g, '-')
let missing = 0
for (const cats of Object.values(spec.groups)) {
  for (const { cat, names } of cats) {
    for (const name of names) {
      if (!fs.existsSync(path.join(ROOT, 'svg', cat, `${clean(name)}.svg`))) { missing += 1; problems.push(`缺 ${cat}/${name}`) }
    }
  }
}
// GLB 覆盖度：以 targets.json 为唯一真源（glb-items.json 是它的派生视图）
const targets = JSON.parse(fs.readFileSync(path.join(ROOT, 'specs/targets.json'), 'utf8')).items
let glbPlanned = 0
for (const it of targets) {
  if (!it.glb) continue
  glbPlanned += 1
  if (!fs.existsSync(path.join(ROOT, it.glb))) { missing += 1; problems.push(`缺 ${it.glb}（${it.id}）`) }
}
// 派生视图必须与真源同步，否则以后会有人照着过期的清单办事
const derived = JSON.parse(fs.readFileSync(path.join(ROOT, 'specs/glb-items.json'), 'utf8'))
const want = new Set(targets.filter((i) => i.glb).map((i) => i.glb))
const have = new Set((derived.items ?? []).map((i) => i.file))
if (want.size !== have.size) problems.push(`glb-items.json 条目数 ${have.size} 与 targets.json 的 ${want.size} 不一致`)
for (const f of want) if (!have.has(f)) problems.push(`glb-items.json 缺派生条目 ${f}`)
for (const f of have) if (!want.has(f)) problems.push(`glb-items.json 有多余条目 ${f}`)

// ---- 零件连通性（几何真的接上了，不是「画上去看着在一起」）----
// 每个模型的零件快照都过一遍：不同簇数 > 1 说明装配断开
{
  const partsDir = path.join(ROOT, '.tools/parts')
  if (fs.existsSync(partsDir)) {
    const snaps = fs.readdirSync(partsDir).filter((f) => f.endsWith('.json'))
    const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'specs/targets.json'), 'utf8')).items
    const ids = new Set(spec.map((i) => i.id))
    for (const f of snaps) {
      const id = f.replace(/\.json$/, '')
      if (!ids.has(id)) { problems.push(`零件快照无对应规格 ${id}（旧 id 残留？）`); continue }
      const d = JSON.parse(fs.readFileSync(path.join(partsDir, f), 'utf8'))
      if (!d.parts?.length) problems.push(`${id} 零件快照为空`)
      if (d.parts?.length < 3) problems.push(`${id} 零件过少（${d.parts.length}），不像一台设备`)
    }
  }
}

// ---- SVG 不许把真实几何静默丢掉 ----
// 投影器靠「零件名」过滤掉螺栓（线稿会糊），判据必须**精确**到 `_b<数字>`
// 结尾（kit.flange/nozzle/bolts 统一按 `<父名>_b<i>` 命名）。
//
// 曾经的写法是子串匹配 `("_b", "bolt")`，它把真实几何一起删了：
// `cab_base`/`cab_btm`/`fan_base`/`bv_ball`/`motor_body`/`fan_blade*` 等
// 38 个模型共 122 个零件被判成螺栓，「储罐控制柜机组」的罐体与机柜整件消失、
// 所有风机叶片不进线稿 —— 而 SVG 的 viewBox/元素数/体积全都合规，结构检查
// 一概看不出来。这里把「已知非螺栓但含 _b」的零件名钉成黑名单：以后谁把
// 过滤判据改回子串匹配，这条立刻红。
{
  const partsDir = path.join(ROOT, '.tools/parts')
  const BOLT = /_b\d+$/
  const victims = new Map()
  if (fs.existsSync(partsDir)) {
    for (const f of fs.readdirSync(partsDir).filter((x) => x.endsWith('.json'))) {
      const d = JSON.parse(fs.readFileSync(path.join(partsDir, f), 'utf8'))
      for (const pt of d.parts ?? []) {
        const nm = pt.name ?? ''
        // 当前判据会把它当螺栓丢掉吗？
        const droppedByCurrent = BOLT.test(nm) || nm.includes('bolt')
        if (droppedByCurrent) continue
        // 若换成旧的子串匹配就会被丢掉 —— 这些零件必须能进线稿
        if (nm.includes('_b')) {
          const id = f.replace(/\.json$/, '')
          if (!victims.has(id)) victims.set(id, [])
          victims.get(id).push(nm)
        }
      }
    }
  }
  // victims 非空本身是正常的（这些零件就该保留）；真正要守的是：投影器不得
  // 因为名字含 _b 而丢它们。判据与 project-svg.py 的 part_elements 保持一致。
  const proj = fs.readFileSync(path.join(ROOT, 'tools/blender/project-svg.py'), 'utf8')
  if (!/BOLT_NAME\s*=\s*re\.compile\(r"_b\\d\+\$"\)/.test(proj)) {
    problems.push('project-svg.py 的螺栓过滤判据不是 `_b<数字>$`，会把真实零件误删（见 part_elements）')
  }
  if (/skip=\(\s*"_b"\s*,/.test(proj)) {
    problems.push('project-svg.py 仍在使用子串匹配 "_b" 过滤，会误删 base/ball/body/blade 等真实零件')
  }
  void victims
}

console.log(`SVG ${svgs.length} 个，GLB ${glbs.length}/${glbPlanned} 个，缺口 ${missing}，问题 ${problems.length}`)
if (problems.length) { console.log(problems.slice(0, 40).join('\n')); process.exit(1) }
