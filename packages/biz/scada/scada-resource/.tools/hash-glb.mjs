#!/usr/bin/env node
/**
 * 生成 specs/glb-sha256.json：每个 GLB 的字节哈希清单。
 *
 * 用途：`finish()` 已把网格规范化，同源重建必须逐字节一致。这份清单跟着
 * GLB 一起提交，`verify.mjs` 拿它当门槛 —— 任何一处非确定性、或改了模型
 * 忘记重建，都会立刻报错。
 *
 * 用法：node .tools/hash-glb.mjs [--check]
 *   --check  只比对不写盘，不一致时退出码 1
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const OUT = path.join(ROOT, 'specs', 'glb-sha256.json')
const check = process.argv.includes('--check')

const walk = (dir) => {
  const out = []
  if (!fs.existsSync(dir)) return out
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name)
    if (item.isDirectory()) out.push(...walk(full))
    else if (item.name.endsWith('.glb')) out.push(full)
  }
  return out
}

const map = {}
for (const file of walk(path.join(ROOT, 'glb')).sort()) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/')
  map[rel] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

if (check) {
  const want = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {}
  const drift = Object.keys(map).filter((k) => map[k] !== want[k])
  const extra = Object.keys(want).filter((k) => !(k in map))
  const gone = Object.keys(map).filter((k) => !(k in want))
  if (drift.length || extra.length || gone.length) {
    console.log(`漂移 ${drift.length}、多余 ${extra.length}、新增 ${gone.length}`)
    for (const k of drift.slice(0, 10)) console.log(`  DIFF ${k}`)
    process.exit(1)
  }
  console.log(`OK ${Object.keys(map).length} 个 GLB 与清单逐字节一致`)
} else {
  fs.writeFileSync(OUT, JSON.stringify(map, null, 1) + '\n')
  console.log(`写入 ${path.relative(ROOT, OUT)}：${Object.keys(map).length} 条`)
}
