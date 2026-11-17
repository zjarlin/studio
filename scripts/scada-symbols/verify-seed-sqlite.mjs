#!/usr/bin/env node
// 工业图元种子的 SQLite 端到端复算：把迁移**真的执行一遍**，再回头核对库里的行。
//
// 与 `check-seed-migrations.mjs` 的分工：
//   * check-*：纯文本比对，证明「SQL 里写的字面量 = 夹具复算值」，不需要数据库；
//   * verify-*（本脚本）：用 `node:sqlite` 的内存库执行两份里的 SQLite 版，证明「跑完之后
//     库里真的是 254 条、重复执行幂等、digest/字节数能从库里内容复算、内容能过图元校验」。
//
// 不连任何真实数据库、不装依赖、不写文件：`:memory:` 用完即弃。Kotlin 侧另有
// `IndustrialSymbolSeedMigrationTest` 在完整迁移链（含触发器与真实列集）上验同一件事。
//
// 用法（仓库根）：node studio/scripts/scada-symbols/verify-seed-sqlite.mjs
// 退出码：0 全绿 / 1 有问题。
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const seedPath = resolve(
  studioRoot,
  'lib/biz/iot/iot-scada/src/main/resources/db/migration-sqlite/V20261117_010000__seed_industrial_symbols.sql'
)
const fixturePath = resolve(studioRoot, 'packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json')
const { ASSET_ID_BASE } = await import('./seed-format.mjs')
const { validateSymbolDefinition } = await import(resolve(studioRoot, 'packages/common/canvas-kernel/src/catalog/catalog.mjs'))

const { DatabaseSync } = await import('node:sqlite')
const seed = readFileSync(seedPath, 'utf8')
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'))
const problems = []
const fail = (message) => problems.push(message)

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

const count = (sql) => db.prepare(sql).get().c
const assets = () => count("SELECT count(*) c FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0")
const history = () => count("SELECT count(*) c FROM iot_scada_asset_change WHERE kind='SYMBOL'")

db.exec(seed)
if (assets() !== fixture.length) fail(`首次执行后资产 ${assets()} 条，夹具 ${fixture.length} 条`)
if (history() !== fixture.length) fail(`首次执行后历史 ${history()} 条，夹具 ${fixture.length} 条`)

// 幂等：再跑两遍，行数与内容都不许变（不是「不报错」就算过）。
// id 是 BIGINT（68 亿亿级别），超出 JS number 安全整数：取出来一律转文本比较。
const SNAPSHOT = "SELECT CAST(id AS TEXT) id, code, content, revision FROM iot_scada_asset WHERE kind='SYMBOL' ORDER BY id"
const before = db.prepare(SNAPSHOT).all()
for (let round = 0; round < 2; round++) db.exec(seed)
const after = db.prepare(SNAPSHOT).all()
if (JSON.stringify(before) !== JSON.stringify(after)) fail('重复执行改动了资产内容或修订号')
if (assets() !== fixture.length || history() !== fixture.length) fail('重复执行新增了资产或历史行')

// 摘要与字节数必须能从库里的内容复算（SQLite 存 TEXT，字节与种子原文一致）。
let digestMismatch = 0
for (const row of db
  .prepare("SELECT code, content_snapshot, digest, content_bytes FROM iot_scada_asset_change WHERE kind='SYMBOL'")
  .all()) {
  const bytes = Buffer.from(row.content_snapshot, 'utf8')
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
  if (digest !== row.digest || bytes.length !== row.content_bytes) digestMismatch++
}
if (digestMismatch) fail(`${digestMismatch} 条历史的 digest 或 content_bytes 与内容原文对不上`)

// 每条内容都能过画布内核的图元校验：种子是「生产可读的图元」而不是一段能入库的 JSON。
let invalid = 0
for (const row of db.prepare("SELECT code, name, content FROM iot_scada_asset WHERE kind='SYMBOL' AND deleted=0").all()) {
  try {
    validateSymbolDefinition({ ...JSON.parse(row.content), code: row.code, name: row.name })
  } catch (error) {
    invalid++
    if (invalid <= 3) fail(`${row.code} 未通过图元校验：${error.message}`)
  }
}
if (invalid > 3) fail(`另有 ${invalid - 3} 条未通过图元校验`)

// 身份：tenant 0、revision 1、未删除、id 与历史 id 成对（资产 + 1）。
const badIdentity = count(`SELECT count(*) c FROM iot_scada_asset a WHERE a.kind='SYMBOL' AND (
  a.tenant_id<>0 OR a.revision<>1 OR a.deleted<>0 OR (a.id - ${ASSET_ID_BASE}) % 2 <> 0)`)
if (badIdentity) fail(`${badIdentity} 条资产的租户/修订/删除标记/id 奇偶不符合约定`)
const badHistory = count(`SELECT count(*) c FROM iot_scada_asset_change h
  JOIN iot_scada_asset a ON a.id=h.asset_id
  WHERE h.kind='SYMBOL' AND (h.id<>a.id+1 OR h.action<>'CREATE' OR h.revision<>1 OR h.tenant_id<>0)`)
if (badHistory) fail(`${badHistory} 条历史的 id/动作/修订/租户不符合约定`)

db.close()

if (problems.length) {
  console.log(`[seed-sqlite] 失败 ${problems.length} 条：`)
  for (const problem of problems) console.log(`  ✗ ${problem}`)
  process.exit(1)
}
console.log(
  `[seed-sqlite] 通过：${fixture.length} 条图元入库，重复执行幂等，digest/字节数可复算，全部通过图元校验。`
)
