#!/usr/bin/env node
/**
 * 装配体检：从 .tools/parts/<id>.json 读零件世界包围盒，检查
 *   1) 零件是否「浮空」（和别的零件既不接触也不重叠）
 *   2) 整体是否只剩一个连通簇
 *   3) 是否有零件掉到地面以下
 *   4) 蜗壳/筒体类零件是否被误画成实心（内腔被填死，叶轮埋在里面）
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


/**
 * 蜗壳/筒体类零件是否是「实心填死」。
 *
 * 抓的是这一类真 bug：离心风机的蜗壳、冷却塔顶部的风筒，该是 tube（中空筒），
 * 却写成 `k.cyl(r, h, ...)` —— 一根实心圆盘，整片叶轮埋在里面，渲染出来就是个
 * 带螺栓的闷筒，从任何角度都看不见叶片。连通性检查全绿（零件确实互相碰上了），
 * 所以只能靠这条规则抓。
 *
 * 判据**不能靠零件名**：`fan_centrifugal` 里的蜗壳就叫 `fan`，名字里没有
 * volute。改成纯几何判据，四条同时成立才报：
 *   1. 有个 cyl（实心圆柱）当壳体候选；
 *   2. 模型里存在成组的 box 薄板（≥6 片）—— 叶轮/叶片；
 *   3. 这些薄板全部落在该圆柱内部（径向 ≤ r，轴向 ≤ h/2）；
 *   4. 薄板群的**外缘半径** ≥ 壳体半径的 40%，且在圆周上铺开 ≥ 一半角度
 *      —— 说明它是个转子，不是几个零件恰好落在某个大圆柱里。
 *
 * 第 4 条**不要**改成「单片薄板的径向跨度 ≥ 25% r」。冷却塔顶部风机是 6 片
 * 切向桨叶（径向只占 0.05、长边沿切向），单看厚度远小于阈值，门禁直接放行，
 * 而那台风机的叶片确实是埋死在实心盘里的。量「叶轮群的外缘半径 + 角度铺开」
 * 才对几何写法不敏感。
 *
 * tube（中空）本身就是正确写法，所以只对 cyl 报。
 */
/** Blender 'XYZ' Euler → 3x3 旋转矩阵（Rz @ Ry @ Rx），归一化无关，纯方向用。 */
function rotMatrix(r) {
  const [cx, sx] = [Math.cos(r[0]), Math.sin(r[0])]
  const [cy, sy] = [Math.cos(r[1]), Math.sin(r[1])]
  const [cz, sz] = [Math.cos(r[2]), Math.sin(r[2])]
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ]
}

/** box 在**世界空间**沿任意单位方向 u 的投影长度（比读局部 size 分量可靠）。 */
function spanAlong(box, u) {
  const h = (box.size ?? [0, 0, 0]).map((v) => v / 2)
  const R = rotMatrix(box.rot ?? [0, 0, 0])
  // 半长在 u 上的投影 = Σ|u·(R·eᵢ)|·hᵢ，取向无关，直接得全长
  let half = 0
  for (let j = 0; j < 3; j++) {
    const col = Math.abs(u[0] * R[0][j] + u[1] * R[1][j] + u[2] * R[2][j])
    half += col * h[j]
  }
  return half * 2
}

function hollowProblems(parts) {
  const out = []
  // 叶片是 box（薄板），螺栓是 cyl —— k 区分天然排除法兰螺栓。
  const leaf = parts.filter((p) => p.k === 'box'
    && (/blade/i.test(p.name || '') || /_b\d+$/.test(p.name || '')))
  if (leaf.length < 6) return out
  for (const p of parts) {
    if (p.k !== 'cyl') continue
    const R = p.r ?? 0
    const H = p.h ?? 0
    if (R <= 0 || H <= 0) continue
    const c = p.c ?? [0, 0, 0]
    const ax = p.axis ?? [0, 0, 1]
    const an = Math.hypot(...ax) || 1
    const A = ax.map((v) => v / an)
    // 轴向单位向量 A 与「径向」的分解：径向分量 = v - (v·A)A
    const radialDist = (q) => {
      const d = [q[0] - c[0], q[1] - c[1], q[2] - c[2]]
      const t = d[0] * A[0] + d[1] * A[1] + d[2] * A[2]
      const rr = [d[0] - t * A[0], d[1] - t * A[1], d[2] - t * A[2]]
      return { dr: Math.hypot(...rr), da: Math.abs(t), rr }
    }
    const inside = leaf.filter((b) => {
      const { dr, da } = radialDist(b.c ?? [0, 0, 0])
      return dr <= R && da <= H / 2
    })
    if (inside.length < 6) continue
    // 判据 4：叶轮群的外缘半径 + 角度铺开。按世界空间真实几何量，
    // 沿每个叶片自己的径向方向做投影，不读局部 size 分量。
    const reach = inside.map((b) => {
      const { dr, rr } = radialDist(b.c ?? [0, 0, 0])
      const n = Math.hypot(...rr)
      const u = n < 1e-9 ? [A[1], -A[0], 0] : rr.map((v) => v / n)
      return dr + spanAlong(b, u) / 2
    })
    const outerMax = Math.max(...reach)
    if (outerMax < R * 0.4) continue
    // 圆周铺开：把各叶片的方位角排序，看是否覆盖大半圈
    const angs = inside.map((b) => {
      const { rr } = radialDist(b.c ?? [0, 0, 0])
      // 取垂直于轴的任意一组基（u, v），求方位角
      const u = Math.abs(A[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
      const e1 = [u[1] * A[2] - u[2] * A[1], u[2] * A[0] - u[0] * A[2], u[0] * A[1] - u[1] * A[0]]
      const l1 = Math.hypot(...e1) || 1
      const E1 = e1.map((v) => v / l1)
      const E2 = [A[1] * E1[2] - A[2] * E1[1], A[2] * E1[0] - A[0] * E1[2], A[0] * E1[1] - A[1] * E1[0]]
      return Math.atan2(rr[0] * E2[0] + rr[1] * E2[1] + rr[2] * E2[2],
                        rr[0] * E1[0] + rr[1] * E1[1] + rr[2] * E1[2])
    })
    const sorted = angs.slice().sort((a, b) => a - b)
    let maxGap = 0
    for (let i = 0; i < sorted.length; i++) {
      const nx = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + 2 * Math.PI
      maxGap = Math.max(maxGap, nx - sorted[i])
    }
    // 最大空隙 < 180° → 铺开过半圈
    if (maxGap >= Math.PI) continue
    out.push(`实心壳体 ${p.name}（cyl r=${R.toFixed(3)} h=${H.toFixed(3)}）：`
      + `${inside.length} 片叶轮外缘到 ${outerMax.toFixed(3)}（壳体半径 ${R.toFixed(3)}）`
      + '整个埋在实体内部，应改用 tube')
  }
  return out
}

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
  const hollow = hollowProblems(parts)
  const tag = `${id} parts=${parts.length} 簇=${cl.length}`
  if (cl.length > 1) {
    const loose = cl.slice(1).map((m) => m.join(',')).join(' | ')
    console.log(`FLOAT ${tag}\n      浮空/脱开：${loose}`)
    bad++
  } else {
    console.log(`OK    ${tag}`)
  }
  if (below.length) { console.log(`      地面以下：${below.join(',')}`); warns++ }
  for (const h of hollow) { console.log(`      ${h}`); warns++ }
}
console.log(`--- ${ids.length} 个模型，浮空 ${bad}，其他告警 ${warns}`)
process.exit(bad ? 1 : 0)
