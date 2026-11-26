#!/usr/bin/env node
// 工业图元种子迁移生成器（按批次遍历）。
//
// 事实源：studio/packages/common/components/canvas-kernel/frontend/catalog/fixtures/industrial-symbols.json（批 1，254 条）
//        与 …/industrial-symbols-batch2.json（批 2，108 条）；逐批生成，互不影响
//         studio/packages/common/components/canvas-kernel/frontend/catalog/fixtures/industrial-symbols-batch2.json（第二批）
// 产物：iot-scada 的 PostgreSQL / SQLite 两份迁移（每批各一份），把图元写成 iot_scada_asset 里的
// `kind='SYMBOL'` 全局资产（tenant 0）并补一条 CREATE 历史。
//
// 为什么要有生成器而不是手写 SQL：图元的几何是数据不是逻辑，手抄必然漂移；
// 生成器保证「同一份 fixture → 同一份字节」，`--check` 让 CI 能判定产物是否过期。
//
// 为什么按批而不是一个大文件：第一批迁移已经在生产上跑过，Flyway 校验和锁死，改不得。
// 新增图元只能新增迁移 —— 批次表在 seed-format.mjs 的 SEED_BATCHES 里。
//
// 用法：
//   node studio/scripts/scada-symbols/build-seed-migrations.mjs                # 生成/覆盖全部批次
//   node studio/scripts/scada-symbols/build-seed-migrations.mjs --check        # 只校验，过期则退出 1
//   node studio/scripts/scada-symbols/build-seed-migrations.mjs --batch 2      # 只处理第二批
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CATALOG_LIMIT,
  REVISION_ID_BASE,
  REVISION_BATCHES,
  SEED_BATCHES,
  SQLITE_ROWS_PER_INSERT,
  loadRows,
  revisionRows
} from './seed-format.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
// 新布局：PostgreSQL 与 SQLite 各一个根（`migrations/{postgres,sqlite}/<lib 之后的原路径>`），
// 不再是 `<模块>/src/main/resources/db/migration{,-sqlite}` 两个子目录。
const postgresDir = resolve(studioRoot, 'migrations/postgres/biz/iot/iot-scada')
const sqliteDir = resolve(studioRoot, 'migrations/sqlite/biz/iot/iot-scada')

/** PG 美元引用：外层 DO 用批次专属标签，内容用 $s$，两者不能相同。 */
function pgQuote(text) {
  if (text.includes('$s$')) throw new Error('图元内容包含 $s$，无法安全内联到美元引用')
  return '$s$' + text + '$s$'
}

/** SQLite 单引号字面量：内容里不允许出现单引号，出现就拒绝而不是转义（保持可读与可 diff）。 */
function sqliteQuote(text) {
  if (text.includes("'")) throw new Error('图元内容包含单引号，无法安全内联到 SQLite 字面量')
  return "'" + text + "'"
}

function header(batch, rows) {
  const bytes = rows.reduce((total, row) => total + row.bytes, 0)
  return [
    `-- 种入工业图元库：${rows.length} 条通用设备图元成为 iot_scada_asset 的全局 SYMBOL 资产（tenant 0）。`,
    '--',
    `-- 来源：${batch.fixture}（画布内核与前端只消费本表，不再内置几何）。`,
    '-- 生成：scripts/scada-symbols/build-seed-migrations.mjs —— 不要手改本文件，改 fixture 后重跑生成器。',
    '--',
    '-- 约定：',
    `--   * 资产 id ${batch.idBase} + 2i、历史 id + 1，i 为 fixture 顺序，因此身份可复现；`,
    '--   * 幂等：同 code 已有有效图元时跳过，既不覆盖内容也不补写历史；',
    '--   * 历史快照与资产内容共用同一份 JSON 原文，digest 为该原文 UTF-8 字节的 SHA-256 前 16 位；',
    `--   * 本批 ${rows.length} 条，原文合计 ${bytes} 字节。`,
    ''
  ].join('\n')
}

function buildPostgres(batch, rows) {
  const idBase = batch.idBase
  const values = rows
    .map((row) => `            (${row.ord}, '${row.code}', '${row.name}', '${row.digest}', ${row.bytes}, ${pgQuote(row.content)})`)
    .join(',\n')
  return [
    header(batch, rows).trimEnd(),
    '-- PostgreSQL 侧 content 为 jsonb：入库文本按 jsonb 规范化，digest 以种子原文为准（与既有种子约定一致）。',
    `DO ${batch.dollarTag}`,
    'DECLARE',
    '    item RECORD;',
    '    inserted_rows INTEGER;',
    'BEGIN',
    '    FOR item IN',
    '        SELECT * FROM (VALUES',
    values,
    '        ) AS t(ord, code, name, digest, bytes, content)',
    '    LOOP',
    '        INSERT INTO iot_scada_asset(',
    '            id, tenant_id, code, name, kind, content, revision, create_time, update_time, deleted',
    '        )',
    '        SELECT',
    `            ${idBase} + 2 * item.ord, 0, item.code, item.name, 'SYMBOL', item.content::jsonb,`,
    '            1, CURRENT_TIMESTAMP, NULL, 0',
    '        WHERE NOT EXISTS (',
    "            SELECT 1 FROM iot_scada_asset WHERE kind='SYMBOL' AND code=item.code AND deleted=0",
    '        )',
    '        ON CONFLICT DO NOTHING;',
    '        GET DIAGNOSTICS inserted_rows = ROW_COUNT;',
    '',
    '        IF inserted_rows = 1 THEN',
    '            INSERT INTO iot_scada_asset_change(',
    '                id, asset_id, tenant_id, code, name, kind, action, revision,',
    '                operator_id, changed_at, digest, content_bytes, content_snapshot',
    '            )',
    '            VALUES(',
    `                ${idBase} + 2 * item.ord + 1, ${idBase} + 2 * item.ord, 0, item.code, item.name,`,
    "                'SYMBOL', 'CREATE', 1, NULL, CURRENT_TIMESTAMP, item.digest, item.bytes, item.content",
    '            );',
    '        END IF;',
    '    END LOOP;',
    'END',
    `${batch.dollarTag};`,
    ''
  ].join('\n')
}

function buildSqlite(batch, rows) {
  const idBase = batch.idBase
  const table = batch.tempTable
  const chunks = []
  for (let start = 0; start < rows.length; start += SQLITE_ROWS_PER_INSERT) {
    const slice = rows.slice(start, start + SQLITE_ROWS_PER_INSERT)
    chunks.push(
      `INSERT INTO ${table}(ord, code, name, digest, bytes, content) VALUES\n` +
        slice
          .map((row) => `    (${row.ord}, '${row.code}', '${row.name}', '${row.digest}', ${row.bytes}, ${sqliteQuote(row.content)})`)
          .join(',\n') +
        ';'
    )
  }
  return [
    header(batch, rows).trimEnd(),
    '-- SQLite 侧 content 为 TEXT：入库字节与 digest 输入逐字节相同，历史摘要可直接复算。',
    '-- 同一连接内重复执行本迁移（测试夹具、手工重跑）时 TEMP 表会残留，',
    '-- 末尾那条 DROP 一旦中途失败就再建不起来，所以建表前先无条件清一次。',
    `DROP TABLE IF EXISTS ${table};`,
    `CREATE TEMP TABLE ${table}(`,
    '    ord INTEGER PRIMARY KEY,',
    '    code TEXT NOT NULL,',
    '    name TEXT NOT NULL,',
    '    digest TEXT NOT NULL,',
    '    bytes INTEGER NOT NULL,',
    '    content TEXT NOT NULL',
    ');',
    ...chunks,
    '',
    'INSERT INTO iot_scada_asset(',
    '    id, tenant_id, code, name, kind, content, revision, create_time, update_time, deleted',
    ')',
    'SELECT',
    `    ${idBase} + 2 * ord, 0, code, name, 'SYMBOL', content,`,
    '    1, CURRENT_TIMESTAMP, NULL, 0',
    `FROM ${table} seed`,
    'WHERE NOT EXISTS (',
    "    SELECT 1 FROM iot_scada_asset WHERE kind='SYMBOL' AND code=seed.code AND deleted=0",
    ');',
    '',
    '-- 历史只补「资产已在本批 id 上、且尚无任何历史」的行：',
    '-- 不能用 changes()（多行 INSERT 返回总数，判断不出单条是否落库），也不能只看资产是否存在',
    '-- （重跑时资产本来就在，会把历史再写一遍并撞主键）。',
    'INSERT INTO iot_scada_asset_change(',
    '    id, asset_id, tenant_id, code, name, kind, action, revision,',
    '    operator_id, changed_at, digest, content_bytes, content_snapshot',
    ')',
    'SELECT',
    `    ${idBase} + 2 * seed.ord + 1, ${idBase} + 2 * seed.ord, 0, seed.code, seed.name,`,
    "    'SYMBOL', 'CREATE', 1, NULL, CURRENT_TIMESTAMP, seed.digest, seed.bytes, seed.content",
    `FROM ${table} seed`,
    'WHERE EXISTS (',
    '    SELECT 1 FROM iot_scada_asset asset',
    `    WHERE asset.id = ${idBase} + 2 * seed.ord AND asset.code = seed.code AND asset.deleted = 0`,
    ')',
    'AND NOT EXISTS (',
    '    SELECT 1 FROM iot_scada_asset_change history',
    `    WHERE history.asset_id = ${idBase} + 2 * seed.ord`,
    ');',
    '',
    `DROP TABLE ${table};`,
    ''
  ].join('\n')
}


/**
 * 修订批次的头部说明：**为什么是 UPDATE 而不是改夹具**要写在产物里，
 * 否则下一个人看到「迁移里有两条 UPDATE」会以为是谁手工补的补丁。
 */
function revisionHeader(batch, rows) {
  return [
    `-- 修订内置图元：${rows.length} 条（${rows.map((row) => row.code).join('、')}）。`,
    '--',
    '-- 来源：冻结夹具 + `scripts/scada-symbols/seed-format.mjs` 的 `REVISION_BATCHES` 声明式差量。',
    '-- 生成：scripts/scada-symbols/build-seed-migrations.mjs —— 不要手改本文件。',
    '--',
    '-- 为什么不是直接改夹具：这些图元已经随批 1 / 批 4 的迁移上线，`flyway_schema_history` 在册，',
    '-- 改夹具会让那两份迁移与夹具永久不一致（校验器立刻报红），而 Flyway 的 checksum 也不允许回改。',
    '-- 所以缺陷只能由新迁移 `UPDATE` 修：内容、摘要、字节数全部由夹具重新派生，不手抄几何。',
    '--',
    '-- 幂等与安全：',
    '--   * 只改「种下后没人动过」的行（`revision = 1` 且 content 仍等于种子原文）；',
    '--   * 库里已被业务改过的行（revision > 1 或内容不同）一律跳过，不覆盖用户改动；',
    '--   * 每条修订补一条 `UPDATE` 历史（历史 id 用 6815111700000090xx 段，避开所有资产 id 区间），',
    '--     重跑时 UPDATE 已经不再命中（revision 已是 2），历史也不会重复写。',
    ''
  ].join('\n')
}

function buildRevisionPostgres(batch, rows) {
  const values = rows
    .map(
      (row) =>
        `            (${row.ord}, '${row.code}', '${row.name}', '${row.digest}', ${row.bytes}, ${pgQuote(row.content)}, ${pgQuote(row.baseContent)}, ${row.historyId})`
    )
    .join(',\n')
  return [
    revisionHeader(batch, rows).trimEnd(),
    '-- PostgreSQL 侧 content 为 jsonb：比对用 `content = base::jsonb`（jsonb 相等是语义相等，不受键序影响），',
    '-- 写入同样走 jsonb，因此「种子写进去的那一份」与「修订时比对的这一份」是同一套规范化结果。',
    `DO ${batch.dollarTag}`,
    'DECLARE',
    '    item RECORD;',
    '    updated_rows INTEGER;',
    'BEGIN',
    '    FOR item IN',
    '        SELECT * FROM (VALUES',
    values,
    '        ) AS t(ord, code, name, digest, bytes, content, base_content, history_id)',
    '    LOOP',
    '        UPDATE iot_scada_asset',
    '           SET name = item.name,',
    '               content = item.content::jsonb,',
    '               revision = revision + 1,',
    '               update_time = CURRENT_TIMESTAMP',
    "         WHERE kind = 'SYMBOL' AND deleted = 0",
    '           AND code = item.code',
    '           AND revision = 1',
    '           AND content = item.base_content::jsonb;',
    '        GET DIAGNOSTICS updated_rows = ROW_COUNT;',
    '',
    '        IF updated_rows = 1 THEN',
    '            INSERT INTO iot_scada_asset_change(',
    '                id, asset_id, tenant_id, code, name, kind, action, revision,',
    '                operator_id, changed_at, digest, content_bytes, content_snapshot',
    '            )',
    '            SELECT',
    "                item.history_id, asset.id, asset.tenant_id, item.code, item.name, 'SYMBOL', 'UPDATE',",
    '                asset.revision, NULL, CURRENT_TIMESTAMP, item.digest, item.bytes, item.content',
    '            FROM iot_scada_asset asset',
    "            WHERE asset.kind = 'SYMBOL' AND asset.deleted = 0 AND asset.code = item.code",
    '            ON CONFLICT DO NOTHING;',
    '        END IF;',
    '    END LOOP;',
    'END',
    `${batch.dollarTag};`,
    ''
  ].join('\n')
}

function buildRevisionSqlite(batch, rows) {
  const table = batch.tempTable
  return [
    revisionHeader(batch, rows).trimEnd(),
    '-- SQLite 侧 content 为 TEXT：比对用逐字节相等（种子写进去的就是这段原文）。',
    `DROP TABLE IF EXISTS ${table};`,
    `CREATE TEMP TABLE ${table}(`,
    '    ord INTEGER PRIMARY KEY,',
    '    code TEXT NOT NULL,',
    '    name TEXT NOT NULL,',
    '    digest TEXT NOT NULL,',
    '    bytes INTEGER NOT NULL,',
    '    content TEXT NOT NULL,',
    '    base_content TEXT NOT NULL,',
    '    history_id INTEGER NOT NULL',
    ');',
    `INSERT INTO ${table}(ord, code, name, digest, bytes, content, base_content, history_id) VALUES`,
    rows
      .map(
        (row) =>
          `    (${row.ord}, '${row.code}', '${row.name}', '${row.digest}', ${row.bytes}, ${sqliteQuote(row.content)}, ${sqliteQuote(row.baseContent)}, ${row.historyId})`
      )
      .join(',\n') +
      ';',
    '',
    'UPDATE iot_scada_asset',
    '   SET name = (SELECT seed.name FROM ' + table + ' seed WHERE seed.code = iot_scada_asset.code),',
    '       content = (SELECT seed.content FROM ' + table + ' seed WHERE seed.code = iot_scada_asset.code),',
    '       revision = revision + 1,',
    '       update_time = CURRENT_TIMESTAMP',
    " WHERE kind = 'SYMBOL' AND deleted = 0 AND revision = 1 AND EXISTS (",
    `    SELECT 1 FROM ${table} seed`,
    '    WHERE seed.code = iot_scada_asset.code AND seed.base_content = iot_scada_asset.content',
    ');',
    '',
    '-- 历史：只给「内容已经是修订后的那一份、修订号恰为 2、且还没有这条修订历史」的行补写。',
    '-- 三个条件缺一不可：`revision = 2` 单看会把「业务自己改过一次」的行误认成我们的修订，',
    '-- `content = seed.content` 才是「这条修订真的生效过」的证据。',
    'INSERT INTO iot_scada_asset_change(',
    '    id, asset_id, tenant_id, code, name, kind, action, revision,',
    '    operator_id, changed_at, digest, content_bytes, content_snapshot',
    ')',
    'SELECT',
    "    seed.history_id, asset.id, asset.tenant_id, seed.code, seed.name, 'SYMBOL', 'UPDATE', 2,",
    '    NULL, CURRENT_TIMESTAMP, seed.digest, seed.bytes, seed.content',
    `FROM ${table} seed`,
    'JOIN iot_scada_asset asset ON asset.code = seed.code',
    " AND asset.kind = 'SYMBOL' AND asset.deleted = 0 AND asset.revision = 2 AND asset.content = seed.content",
    'WHERE NOT EXISTS (',
    '    SELECT 1 FROM iot_scada_asset_change history WHERE history.id = seed.history_id',
    ');',
    '',
    `DROP TABLE ${table};`,
    ''
  ].join('\n')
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
const checkOnly = args.includes('--check')

/** 单个产物「读 → 比 → 写」，`--check` 只比不写；返回是否过期。 */
function emit(output, check) {
  const current = (() => {
    try {
      return readFileSync(output.path, 'utf8')
    } catch {
      return null
    }
  })()
  if (check) {
    const ok = current === output.text
    console.log(`${ok ? 'OK   ' : 'STALE'} ${output.path}`)
    return !ok
  }
  if (current === output.text) {
    console.log(`未变化 ${output.path}`)
    return false
  }
  writeFileSync(output.path, output.text)
  console.log(`写入 ${output.path}`)
  return false
}

let stale = 0
let grandTotal = { symbols: 0, bytes: 0 }

// `--revision N` 只该动修订产物：种子批次已经上线，不该被顺带重写（虽然结果不变）。
const seedBatches = only
  ? SEED_BATCHES.filter((batch) => batch.id === only)
  : onlyRevision
    ? []
    : SEED_BATCHES
if (only && seedBatches.length === 0) {
  // 显式指定了一个只存在于修订表里的编号时给出准确提示，而不是笼统说「没有这批种子」。
  const asRevision = REVISION_BATCHES.some((batch) => batch.id === only)
  throw new Error(asRevision ? `第 ${only} 号是修订批次，请用 --revision ${only}` : `没有第 ${only} 批种子`)
}

for (const batch of seedBatches) {
  const fixturePath = resolve(studioRoot, batch.fixture)
  if (!existsSync(fixturePath)) {
    // 夹具还没生成时不该让其它批次的 --check 变红：明确报「本批缺失」，只在显式指定该批时才算失败。
    const message = `第 ${batch.id} 批夹具不存在：${batch.fixture}`
    if (only) {
      console.error(message)
      process.exit(1)
    }
    console.log(`跳过${message}`)
    continue
  }
  const rows = loadRows(JSON.parse(readFileSync(fixturePath, 'utf8')), batch.idBase)
  for (const output of [
    { path: resolve(postgresDir, batch.migration), text: buildPostgres(batch, rows) },
    { path: resolve(sqliteDir, batch.migration), text: buildSqlite(batch, rows) }
  ]) {
    if (emit(output, checkOnly)) stale++
  }
  const bytes = rows.reduce((total, row) => total + row.bytes, 0)
  grandTotal = { symbols: grandTotal.symbols + rows.length, bytes: grandTotal.bytes + bytes }
  console.log(
    `第 ${batch.id} 批：图元 ${rows.length} 条 / 原文 ${bytes} 字节 / 资产 id ${rows[0].assetId}…${rows.at(-1).assetId}`
  )
  if (rows.length > CATALOG_LIMIT) throw new Error(`第 ${batch.id} 批 ${rows.length} 条超过图库上限 ${CATALOG_LIMIT}`)
}

// 修订批次：输入是「冻结夹具 + 声明式差量」，所以要先按批次号把夹具读成 Map。
const revisionBatches = onlyRevision
  ? REVISION_BATCHES.filter((batch) => batch.id === onlyRevision)
  : only
    ? []
    : REVISION_BATCHES
if (onlyRevision && revisionBatches.length === 0) throw new Error(`没有第 ${onlyRevision} 个修订批次`)

for (const batch of revisionBatches) {
  const fixtureById = new Map()
  const missing = []
  for (const batchId of new Set(batch.entries.map((entry) => entry.source))) {
    const seed = SEED_BATCHES.find((candidate) => candidate.id === batchId)
    const fixturePath = seed ? resolve(studioRoot, seed.fixture) : null
    if (!seed || !existsSync(fixturePath)) {
      missing.push(`第 ${batchId} 批（${seed?.fixture ?? '未登记'}）`)
      continue
    }
    fixtureById.set(batchId, JSON.parse(readFileSync(fixturePath, 'utf8')))
  }
  if (missing.length) {
    const message = `修订批次 ${batch.id} 依赖的夹具不存在：${missing.join('、')}`
    if (onlyRevision) {
      console.error(message)
      process.exit(1)
    }
    console.log(`跳过${message}`)
    continue
  }
  const rows = revisionRows(batch, fixtureById)
  for (const output of [
    { path: resolve(postgresDir, batch.migration), text: buildRevisionPostgres(batch, rows) },
    { path: resolve(sqliteDir, batch.migration), text: buildRevisionSqlite(batch, rows) }
  ]) {
    if (emit(output, checkOnly)) stale++
  }
  console.log(
    `修订批次 ${batch.id}：${rows.length} 条 / ${rows.map((row) => `${row.code}(${row.rule})`).join('、')} / 历史 id 起点 ${REVISION_ID_BASE}`
  )
}

if (!only && !onlyRevision) {
  console.log(`合计 ${grandTotal.symbols} 条 / 原文 ${grandTotal.bytes} 字节`)
}
if (checkOnly && stale > 0) {
  console.error(`有 ${stale} 份迁移与 fixture 不一致，请重跑生成器`)
  process.exit(1)
}
