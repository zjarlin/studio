#!/usr/bin/env node
// 工业图元种子迁移生成器。
//
// 事实源：studio/packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json（254 条）。
// 产物：iot-scada 的 PostgreSQL / SQLite 两份迁移，把图元写成 iot_scada_asset 里的
// `kind='SYMBOL'` 全局资产（tenant 0）并补一条 CREATE 历史。
//
// 为什么要有生成器而不是手写 SQL：254 条图元的几何是数据不是逻辑，手抄必然漂移；
// 生成器保证「同一份 fixture → 同一份字节」，`--check` 让 CI 能判定产物是否过期。
//
// 用法：
//   node studio/scripts/scada-symbols/build-seed-migrations.mjs           # 生成/覆盖两份迁移
//   node studio/scripts/scada-symbols/build-seed-migrations.mjs --check   # 只校验，过期则退出 1
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ASSET_ID_BASE,
  CATALOG_LIMIT,
  MIGRATION_NAME,
  SQLITE_ROWS_PER_INSERT,
  loadRows
} from './seed-format.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const studioRoot = resolve(here, '../..')
const fixturePath = resolve(studioRoot, 'packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json')
const moduleRoot = resolve(studioRoot, 'lib/biz/iot/iot-scada/src/main/resources/db')

/** PG 美元引用：外层 DO 用 $industrial_symbols$，内容用 $s$，两者不能相同。 */
function pgQuote(text) {
  if (text.includes('$s$')) throw new Error('图元内容包含 $s$，无法安全内联到美元引用')
  return '$s$' + text + '$s$'
}

/** SQLite 单引号字面量：内容里不允许出现单引号，出现就拒绝而不是转义（保持可读与可 diff）。 */
function sqliteQuote(text) {
  if (text.includes("'")) throw new Error('图元内容包含单引号，无法安全内联到 SQLite 字面量')
  return "'" + text + "'"
}

function header(rows) {
  const bytes = rows.reduce((total, row) => total + row.bytes, 0)
  return [
    '-- 种入工业图元库：254 条通用设备图元成为 iot_scada_asset 的全局 SYMBOL 资产（tenant 0）。',
    '--',
    '-- 来源：packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json（画布内核与前端只消费本表，不再内置几何）。',
    '-- 生成：scripts/scada-symbols/build-seed-migrations.mjs —— 不要手改本文件，改 fixture 后重跑生成器。',
    '--',
    '-- 约定：',
    '--   * 资产 id 681511170000000001 + 2i、历史 id + 1，i 为 fixture 顺序，因此身份可复现；',
    '--   * 幂等：同 code 已有有效图元时跳过，既不覆盖内容也不补写历史；',
    '--   * 历史快照与资产内容共用同一份 JSON 原文，digest 为该原文 UTF-8 字节的 SHA-256 前 16 位；',
    `--   * 本批 ${rows.length} 条，原文合计 ${bytes} 字节。`,
    ''
  ].join('\n')
}

function buildPostgres(rows) {
  const values = rows
    .map((row) => `            (${row.ord}, '${row.code}', '${row.name}', '${row.digest}', ${row.bytes}, ${pgQuote(row.content)})`)
    .join(',\n')
  return [
    header(rows).trimEnd(),
    '-- PostgreSQL 侧 content 为 jsonb：入库文本按 jsonb 规范化，digest 以种子原文为准（与既有种子约定一致）。',
    'DO $industrial_symbols$',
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
    `            ${ASSET_ID_BASE} + 2 * item.ord, 0, item.code, item.name, 'SYMBOL', item.content::jsonb,`,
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
    `                ${ASSET_ID_BASE} + 2 * item.ord + 1, ${ASSET_ID_BASE} + 2 * item.ord, 0, item.code, item.name,`,
    "                'SYMBOL', 'CREATE', 1, NULL, CURRENT_TIMESTAMP, item.digest, item.bytes, item.content",
    '            );',
    '        END IF;',
    '    END LOOP;',
    'END',
    '$industrial_symbols$;',
    ''
  ].join('\n')
}

function buildSqlite(rows) {
  const chunks = []
  for (let start = 0; start < rows.length; start += SQLITE_ROWS_PER_INSERT) {
    const slice = rows.slice(start, start + SQLITE_ROWS_PER_INSERT)
    chunks.push(
      'INSERT INTO industrial_symbols_seed(ord, code, name, digest, bytes, content) VALUES\n' +
        slice
          .map((row) => `    (${row.ord}, '${row.code}', '${row.name}', '${row.digest}', ${row.bytes}, ${sqliteQuote(row.content)})`)
          .join(',\n') +
        ';'
    )
  }
  return [
    header(rows).trimEnd(),
    '-- SQLite 侧 content 为 TEXT：入库字节与 digest 输入逐字节相同，历史摘要可直接复算。',
    '-- 同一连接内重复执行本迁移（测试夹具、手工重跑）时 TEMP 表会残留，',
    '-- 末尾那条 DROP 一旦中途失败就再建不起来，所以建表前先无条件清一次。',
    'DROP TABLE IF EXISTS industrial_symbols_seed;',
    'CREATE TEMP TABLE industrial_symbols_seed(',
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
    `    ${ASSET_ID_BASE} + 2 * ord, 0, code, name, 'SYMBOL', content,`,
    '    1, CURRENT_TIMESTAMP, NULL, 0',
    'FROM industrial_symbols_seed seed',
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
    `    ${ASSET_ID_BASE} + 2 * seed.ord + 1, ${ASSET_ID_BASE} + 2 * seed.ord, 0, seed.code, seed.name,`,
    "    'SYMBOL', 'CREATE', 1, NULL, CURRENT_TIMESTAMP, seed.digest, seed.bytes, seed.content",
    'FROM industrial_symbols_seed seed',
    'WHERE EXISTS (',
    '    SELECT 1 FROM iot_scada_asset asset',
    `    WHERE asset.id = ${ASSET_ID_BASE} + 2 * seed.ord AND asset.code = seed.code AND asset.deleted = 0`,
    ')',
    'AND NOT EXISTS (',
    '    SELECT 1 FROM iot_scada_asset_change history',
    `    WHERE history.asset_id = ${ASSET_ID_BASE} + 2 * seed.ord`,
    ');',
    '',
    'DROP TABLE industrial_symbols_seed;',
    ''
  ].join('\n')
}

const rows = loadRows(JSON.parse(readFileSync(fixturePath, 'utf8')))
const outputs = [
  { path: resolve(moduleRoot, 'migration', MIGRATION_NAME), text: buildPostgres(rows) },
  { path: resolve(moduleRoot, 'migration-sqlite', MIGRATION_NAME), text: buildSqlite(rows) }
]

const checkOnly = process.argv.includes('--check')
let stale = 0
for (const output of outputs) {
  const current = (() => {
    try {
      return readFileSync(output.path, 'utf8')
    } catch {
      return null
    }
  })()
  if (checkOnly) {
    const ok = current === output.text
    if (!ok) stale++
    console.log(`${ok ? 'OK  ' : 'STALE'} ${output.path}`)
    continue
  }
  if (current === output.text) {
    console.log(`未变化 ${output.path}`)
    continue
  }
  writeFileSync(output.path, output.text)
  console.log(`写入 ${output.path}`)
}

const totalBytes = rows.reduce((total, row) => total + row.bytes, 0)
console.log(`图元 ${rows.length} 条 / 原文 ${totalBytes} 字节 / 资产 id ${rows[0].assetId}…${rows.at(-1).assetId}`)
if (checkOnly && stale > 0) {
  console.error(`有 ${stale} 份迁移与 fixture 不一致，请重跑生成器`)
  process.exit(1)
}
