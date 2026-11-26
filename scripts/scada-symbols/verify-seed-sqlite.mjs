#!/usr/bin/env node
// 工业图元种子的 SQLite 端到端复算：把迁移**真的执行一遍**，再回头核对库里的行。
//
// 与 `check-seed-migrations.mjs` 的分工：
//   * check-*：纯文本比对，证明「SQL 里写的字面量 = 夹具复算值」，不需要数据库；
//   * verify-*（本脚本）：用 `node:sqlite` 的内存库执行 SQLite 版迁移，证明「跑完之后
//     库里真的是夹具那么多条、重复执行幂等、digest/字节数能从库里内容复算、内容能过图元校验」。
//
// 多批共存：同一连接里先跑第 1 批再跑第 2 批，用来证明两批的 id 区间、临时表名、迁移互不干扰
// —— 这正是「加一批图元」在生产上会发生的事（Flyway 顺序执行）。
//
// 修订批次（REVISION_BATCHES）在四批种子之后跑：断言「revision 1 → 2、内容换成修订版、
// 补了一条 UPDATE 历史、重跑不再改动」。修订的幂等性尤其要看**历史条数不变**——
// 只断言「资产内容没变」抓不到「历史被重复写、撞主键后静默跳过」这种情况。
//
// 不连任何真实数据库、不装依赖、不写文件：`:memory:` 用完即弃。Kotlin 侧另有
// `IndustrialSymbolSeedMigrationTest` 在完整迁移链（含触发器与真实列集）上验同一件事。
//
// 用法（仓库根）：node studio/scripts/scada-symbols/verify-seed-sqlite.mjs [--batch N]
// 退出码：0 全绿 / 1 有问题。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const sqliteDir = resolve(studioRoot, 'lib/biz/iot/iot-scada/src/main/resources/db/migration-sqlite')
const { REVISION_BATCHES, SEED_BATCHES, revisionRows } = await import('./seed-format.mjs')
const { validateSymbolDefinition } = await import(resolve(studioRoot, 'packages/common/components/canvas-kernel/frontend/catalog/catalog.mjs'))

const args = process.argv.slice(2)
const only = (() => {
  const at = args.indexOf('--batch')
  if (at < 0) return null
  const value = Number(args[at + 1])
  if (!Number.isInteger(value)) throw new Error('--batch 需要一个批次编号（见 seed-format.mjs 的 SEED_BATCHES）')
  return value
})()

const problems = []
const fail = (message) => problems.push(message)

// 只跑「夹具与迁移都在」的批次；显式 --batch 时缺失即失败。
const batches = []
for (const batch of SEED_BATCHES) {
  if (only && batch.id !== only) continue
  const fixturePath = resolve(studioRoot, batch.fixture)
  const seedPath = resolve(sqliteDir, batch.migration)
  if (!existsSync(fixturePath) || !existsSync(seedPath)) {
    if (only) fail(`第 ${batch.id} 批缺少夹具或迁移：${batch.fixture} / ${batch.migration}`)
    else console.log(`跳过第 ${batch.id} 批：夹具或迁移不存在`)
    continue
  }
  batches.push({
    ...batch,
    seed: readFileSync(seedPath, 'utf8'),
    fixture: JSON.parse(readFileSync(fixturePath, 'utf8'))
  })
}
if (batches.length === 0) {
  console.log('[seed-sqlite] 没有可运行的批次')
  process.exit(only ? 1 : 0)
}

const { DatabaseSync } = await import('node:sqlite')

// 与 iot-contracts 迁移里种子用到的列集一致的最小结构（只建列，不建业务触发器）。
const db = new DatabaseSync(':memory:')
db.exec(`
CREATE TABLE iot_scada_asset (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL, code VARCHAR(80) NOT NULL, name VARCHAR(80) NOT NULL,
  kind VARCHAR(20) NOT NULL, content TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
  create_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, update_time TIMESTAMP, deleted INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX uk_iot_scada_global_symbol_code ON iot_scada_asset(code) WHERE kind='SYMBOL' AND deleted=0;
CREATE TABLE iot_scada_asset_change (
  id BIGINT PRIMARY KEY, asset_id BIGINT NOT NULL, tenant_id BIGINT NOT NULL, code VARCHAR(80) NOT NULL,
  name VARCHAR(80) NOT NULL, kind VARCHAR(16) NOT NULL, action VARCHAR(16) NOT NULL, revision BIGINT NOT NULL,
  operator_id BIGINT, changed_at TIMESTAMP NOT NULL, digest VARCHAR(32), content_bytes INTEGER, content_snapshot TEXT);
`)

const count = (sql, ...params) => db.prepare(sql).get(...params).c
const assets = () => count("SELECT count(*) c FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0")
const history = () => count("SELECT count(*) c FROM iot_scada_asset_change WHERE kind='SYMBOL'")

/**
 * 每批：先跑一遍核对条数，再跑两遍验幂等，最后整批过 digest / 字节数 / 图元校验。
 * 幂等比对用「本批 id 区间内」的快照：第二批入库后，第一批的快照自然包含两批，
 * 那样比不出「第二批重复执行有没有改动第一批」，所以按 id 区间切。
 */
let expectedAssets = 0
let expectedHistory = 0
const codes = new Set()
for (const batch of batches) {
  // 资产 id 必须是奇数：历史 id = 资产 + 1，两者成对且全局唯一，靠的就是「起点奇数 + 步长 2」。
  if (batch.idBase % 2n !== 1n) fail(`第 ${batch.id} 批 idBase ${batch.idBase} 不是奇数，资产与历史 id 会撞车`)
  const before = { assets: assets(), history: history() }
  db.exec(batch.seed)
  if (assets() !== before.assets + batch.fixture.length) {
    fail(`第 ${batch.id} 批首次执行后资产 ${assets()} 条，期望 ${before.assets + batch.fixture.length} 条`)
  }
  if (history() !== before.history + batch.fixture.length) {
    fail(`第 ${batch.id} 批首次执行后历史 ${history()} 条，期望 ${before.history + batch.fixture.length} 条`)
  }
  for (const symbol of batch.fixture) {
    if (codes.has(symbol.code)) fail(`跨批 code 撞车：${symbol.code}`)
    codes.add(symbol.code)
  }
  expectedAssets += batch.fixture.length
  expectedHistory += batch.fixture.length

  // 幂等：再跑两遍，行数与内容都不许变（不是「不报错」就算过）。
  // id 是 BIGINT（68 亿亿级别），超出 JS number 安全整数：取出来一律转文本比较。
  const SNAPSHOT = `SELECT CAST(id AS TEXT) id, code, content, revision FROM iot_scada_asset
    WHERE kind='SYMBOL' AND id BETWEEN ${batch.idBase} AND ${batch.idBase + 2n * BigInt(batch.fixture.length - 1) + 1n}
    ORDER BY id`
  const snapshotBefore = db.prepare(SNAPSHOT).all()
  for (let round = 0; round < 2; round++) db.exec(batch.seed)
  if (JSON.stringify(snapshotBefore) !== JSON.stringify(db.prepare(SNAPSHOT).all())) {
    fail(`第 ${batch.id} 批重复执行改动了资产内容或修订号`)
  }

  // 摘要与字节数必须能从库里的内容复算（SQLite 存 TEXT，字节与种子原文一致）。
  const codesInBatch = batch.fixture.map((symbol) => symbol.code)
  const placeholders = codesInBatch.map(() => '?').join(',')
  let digestMismatch = 0
  for (const row of db
    .prepare(
      `SELECT code, content_snapshot, digest, content_bytes FROM iot_scada_asset_change
       WHERE kind='SYMBOL' AND code IN (${placeholders})`
    )
    .all(...codesInBatch)) {
    const bytes = Buffer.from(row.content_snapshot, 'utf8')
    const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    if (digest !== row.digest || bytes.length !== row.content_bytes) digestMismatch++
  }
  if (digestMismatch) fail(`第 ${batch.id} 批有 ${digestMismatch} 条历史的 digest 或 content_bytes 与内容原文对不上`)

  // 每条内容都能过画布内核的图元校验：种子是「生产可读的图元」而不是一段能入库的 JSON。
  let invalid = 0
  for (const row of db
    .prepare(
      `SELECT code, name, content FROM iot_scada_asset
       WHERE kind='SYMBOL' AND deleted=0 AND code IN (${placeholders})`
    )
    .all(...codesInBatch)) {
    try {
      validateSymbolDefinition({ ...JSON.parse(row.content), code: row.code, name: row.name })
    } catch (error) {
      invalid++
      if (invalid <= 3) fail(`第 ${batch.id} 批 ${row.code} 未通过图元校验：${error.message}`)
    }
  }
  if (invalid > 3) fail(`第 ${batch.id} 批另有 ${invalid - 3} 条未通过图元校验`)
}

if (assets() !== expectedAssets) fail(`两批共存后资产 ${assets()} 条，期望 ${expectedAssets} 条`)
if (history() !== expectedHistory) fail(`两批共存后历史 ${history()} 条，期望 ${expectedHistory} 条`)

// 身份：tenant 0、revision 1、未删除、id 与历史 id 成对（资产 + 1）。
const badIdentity = count(`SELECT count(*) c FROM iot_scada_asset a WHERE a.kind='SYMBOL' AND (
  a.tenant_id<>0 OR a.revision<>1 OR a.deleted<>0 OR (a.id % 2) <> 1)`)
if (badIdentity) fail(`${badIdentity} 条资产的租户/修订/删除标记/id 奇偶不符合约定`)
const badHistory = count(`SELECT count(*) c FROM iot_scada_asset_change h
  JOIN iot_scada_asset a ON a.id=h.asset_id
  WHERE h.kind='SYMBOL' AND (h.id<>a.id+1 OR h.action<>'CREATE' OR h.revision<>1 OR h.tenant_id<>0)`)
if (badHistory) fail(`${badHistory} 条历史的 id/动作/修订/租户不符合约定`)
// 每批的 id 必须从自己的 idBase 起算，否则两批的 ord 会分到同一身份。
// id 是 18 位整数，超出 JS number 精度：范围条件直接内联成 SQL 文本，结果按文本比较。
for (const batch of batches) {
  const last = batch.idBase + 2n * BigInt(batch.fixture.length - 1) + 1n
  const first = db
    .prepare(`SELECT CAST(min(id) AS TEXT) c FROM iot_scada_asset WHERE kind='SYMBOL' AND id BETWEEN ${batch.idBase} AND ${last}`)
    .get().c
  if (first !== String(batch.idBase)) fail(`第 ${batch.id} 批的首条资产 id 是 ${first}，期望 ${batch.idBase}`)
}

/**
 * 修订批次：在四批种子之上真跑一遍修订迁移。
 *
 * 三条判据各自对应一种真实故障：
 * - `revision 1 → 2` + 内容等于修订版：证明 UPDATE 真的命中了（而不是被 base_content 守卫整条跳过）；
 * - 补一条 UPDATE 历史（快照 = 修订版内容）：证明追溯链没断，回滚还有据可查；
 * - 重跑零变化（资产 + 历史都算）：证明幂等守卫有效 —— 少了这一条，
 *   重复执行会拼着撞历史主键，Flyway 直接失败。
 */
const revisionFixtureById = new Map()
for (const seed of SEED_BATCHES) {
  const fixturePath = resolve(studioRoot, seed.fixture)
  if (!existsSync(fixturePath)) continue
  revisionFixtureById.set(seed.id, JSON.parse(readFileSync(fixturePath, 'utf8')))
}
for (const batch of REVISION_BATCHES) {
  if (only && batch.id !== only) continue
  const seedPath = resolve(sqliteDir, batch.migration)
  if (!existsSync(seedPath)) {
    if (only) fail(`修订批次 ${batch.id} 缺少迁移：${batch.migration}`)
    else console.log(`跳过修订批次 ${batch.id}：迁移不存在`)
    continue
  }
  const rows = revisionRows(batch, revisionFixtureById)
  const revisionSql = readFileSync(seedPath, 'utf8')

  /** 修订前的快照：只取本次要改的那几条，比对「别的行有没有被顺手改动」。 */
  const codes = rows.map((row) => row.code)
  const placeholders = codes.map(() => '?').join(',')
  const beforeRows = db
    .prepare(`SELECT CAST(id AS TEXT) id, code, name, content, revision FROM iot_scada_asset WHERE kind='SYMBOL' AND code IN (${placeholders}) ORDER BY code`)
    .all(...codes)
  if (beforeRows.length !== rows.length) {
    fail(`修订批次 ${batch.id} 找到 ${beforeRows.length} 条资产，期望 ${rows.length} 条（种子没跑？）`)
    continue
  }
  const historyBefore = history()

  db.exec(revisionSql)

  const afterRows = db
    .prepare(`SELECT CAST(id AS TEXT) id, code, name, content, revision FROM iot_scada_asset WHERE kind='SYMBOL' AND code IN (${placeholders}) ORDER BY code`)
    .all(...codes)
  if (afterRows.length !== rows.length) fail(`修订批次 ${batch.id} 执行后资产 ${afterRows.length} 条，期望 ${rows.length} 条`)
  for (const row of rows) {
    const want = rows.find((candidate) => candidate.code === row.code)
    const before = beforeRows.find((candidate) => candidate.code === row.code)
    const after = afterRows.find((candidate) => candidate.code === row.code)
    if (!after) {
      fail(`修订批次 ${batch.id} 执行后找不到 ${row.code}`)
      continue
    }
    if (after.revision !== 2) fail(`修订后 ${row.code} 的 revision 是 ${after.revision}，期望 2`)
    if (after.content !== want.content) fail(`修订后 ${row.code} 的内容不是修订版`)
    if (after.name !== want.name) fail(`修订后 ${row.code} 的名称是「${after.name}」，期望「${want.name}」`)
    if (after.id !== before.id) fail(`修订改了 ${row.code} 的身份（${before.id} → ${after.id}）`)
  }
  if (history() !== historyBefore + rows.length) {
    fail(`修订批次 ${batch.id} 补写历史 ${history() - historyBefore} 条，期望 ${rows.length} 条`)
  }
  // 历史本身要能复算：快照 = 修订版内容，digest / 字节数由它重算得出。
  for (const row of rows) {
    // 历史 id 是 18 位整数，超出 JS 安全整数：一律按文本比较，别让 Number() 把尾巴抹平。
    const change = db
      .prepare(
        `SELECT action, revision, digest, content_bytes, content_snapshot FROM iot_scada_asset_change WHERE CAST(id AS TEXT) = ?`,
      )
      .get(row.historyId)
    if (!change) {
      fail(`修订批次 ${batch.id} 缺少 ${row.code} 的 UPDATE 历史（id ${row.historyId}）`)
      continue
    }
    if (change.action !== 'UPDATE') fail(`${row.code} 的修订历史 action 是 ${change.action}，期望 UPDATE`)
    if (change.revision !== 2) fail(`${row.code} 的修订历史 revision 是 ${change.revision}，期望 2`)
    if (change.content_snapshot !== row.content) fail(`${row.code} 的修订历史快照不是修订版内容`)
    const bytes = Buffer.from(change.content_snapshot, 'utf8')
    const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    if (digest !== change.digest || bytes.length !== change.content_bytes) {
      fail(`${row.code} 的修订历史 digest / 字节数与快照对不上`)
    }
  }

  // 幂等：再跑两遍，资产与历史都必须是零变化。
  const snapshot = () =>
    JSON.stringify(
      db
        .prepare(`SELECT CAST(id AS TEXT) id, code, name, content, revision FROM iot_scada_asset WHERE kind='SYMBOL' AND code IN (${placeholders}) ORDER BY code`)
        .all(...codes),
    )
  const frozen = snapshot()
  const frozenHistory = history()
  for (let round = 0; round < 2; round++) db.exec(revisionSql)
  if (snapshot() !== frozen) fail(`修订批次 ${batch.id} 重复执行改动了资产内容或修订号`)
  if (history() !== frozenHistory) fail(`修订批次 ${batch.id} 重复执行又写了 ${history() - frozenHistory} 条历史`)

  // 修订后的内容仍要能过画布内核的图元校验（改 y / 改名不该把一条图元改坏）。
  for (const row of rows) {
    const stored = db.prepare(`SELECT name, content FROM iot_scada_asset WHERE kind='SYMBOL' AND code = ?`).get(row.code)
    try {
      validateSymbolDefinition({ ...JSON.parse(stored.content), code: row.code, name: stored.name })
    } catch (error) {
      fail(`修订后 ${row.code} 未通过图元校验：${error.message}`)
    }
  }
  console.log(`修订批次 ${batch.id}：${rows.length} 条已修订（${rows.map((row) => row.code).join('、')}）`)
}

db.close()

if (problems.length) {
  console.log(`[seed-sqlite] 失败 ${problems.length} 条：`)
  for (const problem of problems) console.log(`  ✗ ${problem}`)
  process.exit(1)
}
console.log(
  `[seed-sqlite] 通过：${batches.length} 批共 ${expectedAssets} 条图元入库、${REVISION_BATCHES.length} 个修订批次已生效，重复执行幂等，digest/字节数可复算，全部通过图元校验。`
)
