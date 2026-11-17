#!/usr/bin/env node
// 工业图元种子迁移的内容复算：不执行数据库，只把产物里的字面量读回来与夹具逐条比对。
//
// 为什么不能只靠 `build-seed-migrations.mjs --check`：那只证明「文件与生成器一致」，
// 生成器自己算错（键序、摘要、id、字节数）时两边一起错，检查照样全绿。
// 这里用同一份 `seed-format.mjs` 独立重算一遍，再与 SQL 里真实写着的值对比 ——
// 两边只要有一处漂移就报红，并点名是哪一条图元的哪个字段。
//
// 按批次遍历（SEED_BATCHES）：第一批已上线，产物字节必须保持不变；第二批同样逐条复算。
//
// 用法（仓库根，本机可跑，不连库、不装依赖）：
//   node studio/scripts/scada-symbols/check-seed-migrations.mjs            # 全部批次
//   node studio/scripts/scada-symbols/check-seed-migrations.mjs --batch 2   # 只查第二批
// 退出码：0 全绿 / 1 有不一致。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SEED_BATCHES, loadRows } from './seed-format.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const repoRoot = resolve(studioRoot, '..')
const moduleRoot = resolve(studioRoot, 'lib/biz/iot/iot-scada/src/main/resources/db')

const problems = []
const fail = (where, message) => problems.push(`${where}: ${message}`)

/** 元组形如 `(ord, 'code', 'name', 'digest', bytes, <content>)`；content 用美元引用或单引号包裹。 */
const TUPLE = /\((\d+), '([^']*)', '([^']*)', '([^']*)', (\d+), /g

function parseRows(text, quote, where) {
  const rows = []
  for (const match of text.matchAll(TUPLE)) {
    const start = match.index + match[0].length
    const terminator = quote === 'dollar' ? '$s$' : "'"
    if (!text.startsWith(terminator, start)) {
      fail(where, `第 ${match[1]} 条 ord=${match[1]} 的内容没有预期的引用符 ${terminator}`)
      continue
    }
    const contentStart = start + terminator.length
    const contentEnd = text.indexOf(terminator, contentStart)
    if (contentEnd < 0) {
      fail(where, `ord=${match[1]} 的内容引用没有闭合`)
      continue
    }
    rows.push({
      ord: Number(match[1]),
      code: match[2],
      name: match[3],
      digest: match[4],
      bytes: Number(match[5]),
      content: text.slice(contentStart, contentEnd)
    })
  }
  return rows
}

/** 第一个差异位置 + 两侧片段，长内容只截到差异点附近。 */
function describeContentDiff(actual, expected) {
  const limit = Math.min(actual.length, expected.length)
  let at = 0
  while (at < limit && actual[at] === expected[at]) at++
  if (at === limit) return `长度不同（种子 ${actual.length} / 复算 ${expected.length}），前 ${limit} 字符相同`
  const from = Math.max(0, at - 24)
  const slice = (text) => JSON.stringify(text.slice(from, at + 24))
  return `第 ${at} 个字符起不同：种子 ${slice(actual)} / 复算 ${slice(expected)}`
}

const args = process.argv.slice(2)
const only = (() => {
  const at = args.indexOf('--batch')
  if (at < 0) return null
  const value = Number(args[at + 1])
  if (!Number.isInteger(value)) throw new Error('--batch 需要一个批次编号（见 seed-format.mjs 的 SEED_BATCHES）')
  return value
})()

const batches = only ? SEED_BATCHES.filter((batch) => batch.id === only) : SEED_BATCHES
if (batches.length === 0) throw new Error(`没有第 ${only} 批种子`)

let checked = 0
for (const batch of batches) {
  const fixturePath = resolve(studioRoot, batch.fixture)
  if (!existsSync(fixturePath)) {
    if (only) fail(batch.fixture, '第 ' + batch.id + ' 批夹具不存在，请先合并 SVG 源')
    else console.log(`跳过第 ${batch.id} 批：夹具不存在（${batch.fixture}）`)
    continue
  }
  /** 期望行：夹具独立复算（与生成器同一份约定，但这次是校验期重新算）。 */
  const expected = loadRows(JSON.parse(readFileSync(fixturePath, 'utf8')), batch.idBase)
  const files = [
    { label: 'PostgreSQL', path: resolve(moduleRoot, 'migration', batch.migration), quote: 'dollar' },
    { label: 'SQLite', path: resolve(moduleRoot, 'migration-sqlite', batch.migration), quote: 'single' }
  ]

  for (const file of files) {
    const where = relative(repoRoot, file.path)
    const text = (() => {
      try {
        return readFileSync(file.path, 'utf8')
      } catch {
        fail(where, '迁移文件不存在，请先跑生成器')
        return null
      }
    })()
    if (text === null) continue

    const actual = parseRows(text, file.quote, where)
    if (actual.length !== expected.length) {
      fail(where, `解析到 ${actual.length} 条，夹具是 ${expected.length} 条`)
    }
    const seen = new Set()
    for (const row of actual) {
      const want = expected[row.ord]
      if (!want) {
        fail(where, `ord=${row.ord} 超出夹具范围（${expected.length} 条）`)
        continue
      }
      if (seen.has(row.code)) fail(where, `code 重复：${row.code}`)
      seen.add(row.code)
      for (const field of ['code', 'name', 'digest', 'bytes', 'content']) {
        if (row[field] === want[field]) continue
        // 只报「不一致」等于让人自己去 400 KB 里找差处；内容还要给出第一个差异的位置与两侧片段。
        if (field === 'content') fail(where, `${row.code} 的内容与夹具不一致：${describeContentDiff(row.content, want.content)}`)
        else fail(where, `${row.code} 的 ${field} 与夹具不一致（种子 ${row[field]} / 复算 ${want[field]}）`)
      }
    }
    // 身份是 `idBase + 2 * ord`，历史 = 资产 + 1：SQL 里写成表达式而不是逐行字面量，
    // 所以这里核对的是表达式模板与上下界，而不是逐行 id 字符串。
    const idBase = batch.idBase
    const assetExpr = new RegExp(`${idBase} \\+ 2 \\* (?:item|seed)\\.ord`, 'g')
    if (!assetExpr.test(text)) fail(where, `缺少资产 id 表达式 ${idBase} + 2 * ord`)
    assetExpr.lastIndex = 0
    const assetHits = [...text.matchAll(assetExpr)].length
    if (assetHits < 2) fail(where, `资产 id 表达式只出现 ${assetHits} 次（资产与历史各需一次）`)
    if (!text.includes(`${idBase} + 2 * `)) {
      fail(where, '资产 id 起点不是本批约定的 idBase')
    }
    // 首条与末条的 id 由 ord 推导，SQL 里没有字面量可查，所以核对「声明条数」与夹具一致：
    // 少了这一步，夹具加一条而无序列表述不变时，身份区间就对不上。
    if (expected[0].assetId !== idBase) fail(where, `首条资产 id 应为 ${idBase}`)
    if (!text.includes(`本批 ${expected.length} 条`)) {
      fail(where, `头部声明的条数不是 ${expected.length} 条`)
    }
    // 幂等守卫：资产侧「同 code 已有有效图元就跳过」，历史侧「只补本批 id 上没有历史的那条」。
    if (!/NOT EXISTS \(\s*SELECT 1 FROM iot_scada_asset WHERE kind='SYMBOL' AND code=(?:item|seed)\.code AND deleted=0\s*\)/.test(text)) {
      fail(where, '缺少按 code 的幂等守卫，重复执行会覆盖已有图元')
    }
    // 历史侧守卫两条路线都合法：PG 用 `GET DIAGNOSTICS inserted_rows`（只有真插进去才写历史），
    // SQLite 用「本批 id 上还没有历史」的 NOT EXISTS。只接受这两种，别的写法一律报红。
    const historyGuarded =
      /IF inserted_rows = 1 THEN/.test(text) || /NOT EXISTS \(\s*SELECT 1 FROM iot_scada_asset_change history/.test(text)
    if (!historyGuarded) fail(where, '缺少「已有历史就不补写」的守卫，重复执行会撞历史主键')
    // 批次隔离：每批必须有独立的 id 前缀，否则两批的 ord=0 会分配到同一个资产 id。
    for (const other of SEED_BATCHES) {
      if (other.id === batch.id) continue
      if (other.idBase === idBase) fail(where, `与第 ${other.id} 批共用 idBase ${idBase}，身份会撞车`)
      if (other.tempTable === batch.tempTable) fail(where, `与第 ${other.id} 批共用临时表名`)
      if (other.migration === batch.migration) fail(where, `与第 ${other.id} 批共用迁移文件名`)
    }
    checked++
  }
  console.log(`第 ${batch.id} 批：${expected.length} 条（${batch.migration}）`)
}

if (problems.length) {
  console.log(`[seed-check] 失败 ${problems.length} 条：`)
  for (const problem of problems) console.log(`  ✗ ${problem}`)
  process.exit(1)
}
console.log(`[seed-check] 通过：${checked} 份迁移的图元内容、摘要、字节数与身份均与夹具一致，幂等守卫齐全。`)
