#!/usr/bin/env node
// 工业图元种子迁移的内容复算：不执行数据库，只把产物里的字面量读回来与夹具逐条比对。
//
// 为什么不能只靠 `build-seed-migrations.mjs --check`：那只证明「文件与生成器一致」，
// 生成器自己算错（键序、摘要、id、字节数）时两边一起错，检查照样全绿。
// 这里用同一份 `seed-format.mjs` 独立重算一遍，再与 SQL 里真实写着的值对比 ——
// 两边只要有一处漂移就报红，并点名是哪一条图元的哪个字段。
//
// 按批次遍历（SEED_BATCHES）：第一批已上线，产物字节必须保持不变；后面几批同样逐条复算。
// 修订批次（REVISION_BATCHES）另走一段：它的 expected 由「冻结夹具 + 声明式差量」派生，
// 所以这里额外核对 `base_content` 真的是夹具原文（改夹具 = 基点过期，必须报红）。
//
// 用法（仓库根，本机可跑，不连库、不装依赖）：
//   node studio/scripts/scada-symbols/check-seed-migrations.mjs            # 全部批次
//   node studio/scripts/scada-symbols/check-seed-migrations.mjs --batch 2   # 只查第二批
// 退出码：0 全绿 / 1 有不一致。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  REVISION_BATCHES,
  SEED_BATCHES,
  describeContentDiff,
  loadRows,
  revisionRows,
  verifyRevisionText
} from './seed-format.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const repoRoot = resolve(studioRoot, '..')
// 新布局：PostgreSQL 与 SQLite 各一个根（`migrations/{postgres,sqlite}/<lib 之后的原路径>`），
// 不再是 `<模块>/src/main/resources/db/migration{,-sqlite}` 两个子目录。
const postgresDir = resolve(studioRoot, 'migrations/postgres/biz/iot/iot-scada')
const sqliteDir = resolve(studioRoot, 'migrations/sqlite/biz/iot/iot-scada')

const problems = []
const fail = (where, message) => problems.push(`${where}: ${message}`)

/**
 * 一份逻辑迁移对应两个物理文件（PG 用 `$s$` 美元引用、SQLite 用单引号）。
 * 种子批次与修订批次都按这份清单遍历，避免「加了 SQLite 忘了 PG」这类漏检。
 */
const migrationFiles = (batch) => [
  { path: resolve(postgresDir, batch.migration), quote: 'dollar' },
  { path: resolve(sqliteDir, batch.migration), quote: 'single' }
]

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

/**
 * 修订批次校验：期望值来自「冻结夹具 + 差量」，所以能顺带证明**夹具没被偷偷改过**。
 *
 * 判据本身全在 `verifyRevisionText`（`seed-format.mjs` 的纯函数，可直接喂负样本）；
 * 这里只负责「找到文件 → 读文本 → 把问题逐条记进 problems」，不再自己实现一份判据。
 * 两份实现会漂移：改了一处忘了另一处时，负样本只红一边，另一边的检查形同虚设。
 */
function checkRevision(batch, fixtureById) {
  const expected = revisionRows(batch, fixtureById)
  for (const file of migrationFiles(batch)) {
    const where = relative(repoRoot, file.path)
    let text
    try {
      text = readFileSync(file.path, 'utf8')
    } catch {
      fail(where, '修订迁移不存在，请先跑生成器')
      continue
    }
    for (const problem of verifyRevisionText(text, file.quote, batch, fixtureById)) fail(where, problem)
    checked++
  }
  console.log(
    `修订批次 ${batch.id}：${expected.length} 条（${expected.map((row) => `${row.code}·${row.rule}`).join('、')}）`
  )
}

const args = process.argv.slice(2)
const optionValue = (flag) => {
  const at = args.indexOf(flag)
  if (at < 0) return null
  const value = Number(args[at + 1])
  if (!Number.isInteger(value)) throw new Error(`${flag} 需要一个编号（见 seed-format.mjs 的 SEED_BATCHES / REVISION_BATCHES）`)
  return value
}
const only = optionValue('--batch')
const onlyRevision = optionValue('--revision')

const batches = only ? SEED_BATCHES.filter((batch) => batch.id === only) : onlyRevision ? [] : SEED_BATCHES
if (only && batches.length === 0) throw new Error(`没有第 ${only} 批种子`)
if (onlyRevision && !REVISION_BATCHES.some((batch) => batch.id === onlyRevision)) {
  throw new Error(`没有第 ${onlyRevision} 个修订批次`)
}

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
  for (const file of migrationFiles(batch)) {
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

// 4) 修订批次：解析夹具 → 派生期望 → 与产物逐字段比对。
for (const batch of REVISION_BATCHES) {
  if (onlyRevision && batch.id !== onlyRevision) continue
  if (only && !onlyRevision) continue
  const fixtureById = new Map()
  const missing = []
  for (const batchId of new Set(batch.entries.map((entry) => entry.source))) {
    const seed = SEED_BATCHES.find((candidate) => candidate.id === batchId)
    const fixturePath = seed ? resolve(studioRoot, seed.fixture) : null
    if (!seed || !fixturePath || !existsSync(fixturePath)) {
      missing.push(`第 ${batchId} 批（${seed?.fixture ?? '未登记'}）`)
      continue
    }
    fixtureById.set(batchId, JSON.parse(readFileSync(fixturePath, 'utf8')))
  }
  if (missing.length) {
    fail(batch.migration, `修订批次 ${batch.id} 依赖的夹具不存在：${missing.join('、')}`)
    continue
  }
  checkRevision(batch, fixtureById)
}

if (problems.length) {
  console.log(`[seed-check] 失败 ${problems.length} 条：`)
  for (const problem of problems) console.log(`  ✗ ${problem}`)
  process.exit(1)
}
console.log(
  `[seed-check] 通过：${checked} 份迁移的图元内容、摘要、字节数与身份均与夹具（含修订基点）一致，幂等守卫齐全。`,
)
