#!/usr/bin/env node
// studio 侧的「项目指令预算」门禁（`bun run check:agents`）。
//
// 判据实现在 `scripts/lib/agents-budget.mjs`（与宿主的 `scripts/lib/agents-budget.mjs`
// 是同一份——宿主那份只 `export *` 转发到这里）。studio 单独检出时本目录就是唯一的工作区根，
// 这条守卫是那时**唯一**还在的预算门禁：45 个含 AGENTS.md 的 cwd 里有 43 个在 studio 内。
//
// 用法与退出码同宿主：`--budget N` / `--headroom N` / `--json` / `--root DIR`；0 全绿 / 1 有超限 / 2 参数错误。
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { DEFAULT_BUDGET, MIN_HEADROOM, evaluate } from './lib/agents-budget.mjs'

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const json = args.includes('--json')
const numArg = (name, fallback) => {
  const i = args.indexOf(name)
  if (i < 0) return fallback
  const raw = args[i + 1]
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) {
    console.error(`${name} 需要一个正数，收到 ${raw}`)
    process.exit(2)
  }
  return value
}
const rootIndex = args.indexOf('--root')
const STUDIO_ROOT = rootIndex >= 0 ? resolve(args[rootIndex + 1]) : DEFAULT_ROOT
const budget = numArg('--budget', DEFAULT_BUDGET)
const minHeadroom = numArg('--headroom', MIN_HEADROOM)

// 宿主形态下 studio 的父目录是宿主根：那一层的 `AGENTS.md` **不计入** studio 的链
// （studio 是独立 git 子仓），但它自己的包级文件要算——所以 roots 只有 studio 自己。
// `--root` 指到夹具树时同样只算那一棵。
const result = evaluate({ roots: [STUDIO_ROOT], scan: [STUDIO_ROOT], budget, minHeadroom })
const { rows, over, tight } = result
const min = rows.length > 0 ? Math.min(...rows.map((r) => r.headroom)) : 0

if (json) {
  console.log(JSON.stringify(result, null, 2))
} else {
  for (const r of over) {
    console.error(`❌ ${r.cwd}  合并 ${r.total}B > 预算 ${budget}B（超 ${r.total - budget}B）`)
    for (const f of r.files) console.error(`     ${String(f.bytes).padStart(6)}B  ${f.file}`)
  }
  for (const r of tight) {
    console.warn(`⚠️  ${r.cwd}  合并 ${r.total}B，余量只剩 ${r.headroom}B（下限 ${minHeadroom}B）`)
  }
  if (over.length === 0 && tight.length === 0) {
    console.log(`✅ 项目指令预算通过：${rows.length} 个 cwd 全部 ≤ ${budget}B（最小余量 ${min}B）`)
  }
}
if (over.length > 0) {
  console.error('')
  console.error('修法（按优先级）：')
  console.error('  1. 把「实测证据 / 逐文件清单 / 已验证输出」搬进同包 docs/，AGENTS.md 只留判据与指针；')
  console.error('  2. 合并重复段落（studio 与包级常写同一套 DI / bun 规则，保留一处，另一处给链接）；')
  console.error('  3. 不要在叶子包里重复根文件已有的规则。')
  process.exit(1)
}
if (tight.length > 0) {
  console.error('')
  console.error(`余量不足 ${minHeadroom}B：请再瘦身，不要把预算卡在临界点。`)
  process.exit(1)
}
