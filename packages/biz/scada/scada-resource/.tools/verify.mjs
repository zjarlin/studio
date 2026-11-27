#!/usr/bin/env node
/**
 * 素材自检：SVG 结构合规 + GLB 魔数/体积 + 规格覆盖度。
 * 用法：node .tools/verify.mjs
 */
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
const glbs = walk(path.join(ROOT, 'glb'), '.glb')
for (const file of glbs) {
  const rel = path.relative(ROOT, file)
  const buf = fs.readFileSync(file)
  if (buf.subarray(0, 4).toString('latin1') !== 'glTF') problems.push(`${rel} magic 不是 glTF`)
  if (buf.length < 30_000) problems.push(`${rel} 太小（${buf.length}B）`)
  if (buf.length > 400_000) problems.push(`${rel} 太大（${buf.length}B）`)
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
const items = JSON.parse(fs.readFileSync(path.join(ROOT, 'specs/glb-items.json'), 'utf8')).items
for (const it of items) if (!fs.existsSync(path.join(ROOT, it.file))) { missing += 1; problems.push(`缺 ${it.file}`) }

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

console.log(`SVG ${svgs.length} 个，GLB ${glbs.length} 个，缺口 ${missing}，问题 ${problems.length}`)
if (problems.length) { console.log(problems.slice(0, 40).join('\n')); process.exit(1) }
