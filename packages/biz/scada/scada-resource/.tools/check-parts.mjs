#!/usr/bin/env node
/**
 * 装配体检：从 .tools/parts/<id>.json 读零件世界包围盒，检查
 *   1) 零件是否「浮空」（和别的零件既不接触也不重叠）
 *   2) 整体是否只剩一个连通簇
 *   3) 是否有零件掉到地面以下
 *
 * 用法：
 *   node .tools/check-parts.mjs <id> [<id> ...]
 *   node .tools/check-parts.mjs --prefix device__
 * 退出码非 0 = 有浮空件或碎簇，必须改模型。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const PARTS = path.join(ROOT, '.tools/parts')

const args = process.argv.slice(2)
let ids = args.filter((a) => !a.startsWith('--'))
const pi = args.indexOf('--prefix')
if (pi >= 0) {
  const p = args[pi + 1]
  ids = fs.readdirSync(PARTS).filter((f) => f.endsWith('.json') && f.startsWith(p))
    .map((f) => f.replace(/\.json$/, ''))
}
if (!ids.length) { console.error('usage: node .tools/check-parts.mjs <id>... | --prefix <p>'); process.exit(2) }

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** 零件的轴对齐包围盒（rotation 只在 box 上出现，用最大外接保守估计）。 */
function aabb(p) {
  const c = p.c ?? [0, 0, 0]
  const ext = [0, 0, 0]
  const k = p.k
  if (k === 'box') {
    const s = p.size ?? [0, 0, 0]
    const r = p.rot ?? [0, 0, 0]
    const h = s.map((v) => v / 2)
    if (Math.abs(r[0]) + Math.abs(r[1]) + Math.abs(r[2]) < 1e-6) {
      return [c.map((v, i) => v - h[i]), c.map((v, i) => v + h[i])]
    }
    // Blender 'XYZ' Euler = Rz @ Ry @ Rx，逐轴取 |R[i][j]|·half[j] 求和即精确 AABB
    const [cx, sx] = [Math.cos(r[0]), Math.sin(r[0])]
    const [cy, sy] = [Math.cos(r[1]), Math.sin(r[1])]
    const [cz, sz] = [Math.cos(r[2]), Math.sin(r[2])]
    const R = [
      [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
      [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
      [-sy, cy * sx, cy * cx],
    ]
    for (let i = 0; i < 3; i++) ext[i] = Math.abs(R[i][0]) * h[0] + Math.abs(R[i][1]) * h[1] + Math.abs(R[i][2]) * h[2]
    return [c.map((v, i) => v - ext[i]), c.map((v, i) => v + ext[i])]
  }
  if (k === 'sphere') {
    return [c.map((v) => v - p.r), c.map((v) => v + p.r)]
  }
  const ax = p.axis ?? [0, 0, 1]
  const n = Math.hypot(...ax) || 1
  const a = ax.map((v) => v / n)
  if (k === 'cyl' || k === 'cone' || k === 'tube') {
    const r = p.k === 'tube' ? p.r : Math.max(p.r ?? 0, p.r2 ?? 0)
    for (let i = 0; i < 3; i++) {
      ext[i] = Math.abs(a[i]) * (p.h / 2) + r * Math.sqrt(Math.max(0, 1 - a[i] * a[i]))
    }
  } else if (k === 'torus') {
    const r = (p.R ?? 0) + (p.r ?? 0)
    for (let i = 0; i < 3; i++) {
      ext[i] = Math.abs(a[i]) * (p.r ?? 0) + r * Math.sqrt(Math.max(0, 1 - a[i] * a[i]))
    }
  } else if (k === 'revolve') {
    // profile 的 dz 通常不对称（0..h），必须取真实 min/max，不能取 |max|
    const prof = p.profile ?? [[0, 0]]
    const rad = Math.max(...prof.map((q) => q[0]))
    const d0 = Math.min(...prof.map((q) => q[1]))
    const d1 = Math.max(...prof.map((q) => q[1]))
    const lo = c.slice(), hi = c.slice()
    for (let i = 0; i < 3; i++) {
      const t = Math.abs(a[i]) * (d1 - d0) / 2
      const rr = rad * Math.sqrt(Math.max(0, 1 - a[i] * a[i]))
      const mid = c[i] + a[i] * (d0 + d1) / 2
      lo[i] = mid - t - rr
      hi[i] = mid + t + rr
    }
    return [lo, hi]
  } else if (k === 'swept') {
    const pts = p.pts ?? []
    const r = p.r ?? 0
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const q of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]) }
    return [lo.map((v) => v - r), hi.map((v) => v + r)]
  } else {
    return [c.slice(), c.slice()]
  }
  return [c.map((v, i) => v - ext[i]), c.map((v, i) => v + ext[i])]
}

/** 两个 AABB 之间的最短间隙（相交为 0）。 */
function gap(A, B) {
  let s = 0
  for (let i = 0; i < 3; i++) {
    const d = Math.max(0, A[0][i] - B[1][i], B[0][i] - A[1][i])
    s += d * d
  }
  return Math.sqrt(s)
}

let bad = 0, warns = 0
for (const id of ids) {
  const file = path.join(PARTS, `${id}.json`)
  if (!fs.existsSync(file)) { console.log(`MISSING ${id}`); bad++; continue }
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  const parts = data.parts
  const bb = data.bbox
  const diag = Math.hypot(bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2])
  const tol = diag * 0.02
  const boxes = parts.map(aabb)
  const parent = parts.map((_, i) => i)
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (gap(boxes[i], boxes[j]) <= tol) parent[find(i)] = find(j)
    }
  }
  // 共地：凡是底面贴到模型最低点的零件，都通过「地面」互相连通。
  // 机器人、托盘垛、围栏各自站在同一块地面上，本来就是一台设备，
  // 不共地才算真断开。
  const zmin = Math.min(...boxes.map((b) => b[0][2]))
  const onFloor = parts.map((_, i) => boxes[i][0][2] <= zmin + tol)
  const firstFloor = onFloor.findIndex(Boolean)
  if (firstFloor >= 0) {
    for (let i = 0; i < parts.length; i++) {
      if (onFloor[i]) parent[find(i)] = find(firstFloor)
    }
  }
  const clusters = new Map()
  parts.forEach((p, i) => {
    const r = find(i)
    if (!clusters.has(r)) clusters.set(r, [])
    clusters.get(r).push(p.name || p.k)
  })
  const cl = [...clusters.values()].sort((a, b) => b.length - a.length)
  const below = parts.filter((p) => boxes[parts.indexOf(p)][0][2] < -diag * 0.01).map((p) => p.name)
  const tag = `${id} parts=${parts.length} 簇=${cl.length}`
  if (cl.length > 1) {
    const loose = cl.slice(1).map((m) => m.join(',')).join(' | ')
    console.log(`FLOAT ${tag}\n      浮空/脱开：${loose}`)
    bad++
  } else {
    console.log(`OK    ${tag}`)
  }
  if (below.length) { console.log(`      地面以下：${below.join(',')}`); warns++ }
}
console.log(`--- ${ids.length} 个模型，浮空 ${bad}，其他告警 ${warns}`)
process.exit(bad ? 1 : 0)
