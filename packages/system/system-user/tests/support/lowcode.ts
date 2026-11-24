import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Db } from '@zjarlin/grm-db/backend'
import { query } from './grm.ts'

/**
 * `lowcode_runtime_contract` 的**真契约快照**夹具。
 *
 * 为什么从 Flyway 迁移里**读出原 JSON** 而不是在测试里手写一份属性表：
 *
 * 手写的那份就是「硬编码字段表」，而它恰恰是这条能力要消除的东西 ——
 * `required` / `createWritable` / `identifier` 三个标志的任意一个抄错，
 * `create` 的必填判定就会与运行时不同，而那种差异在测试里全绿、在真库上 400。
 * 读真迁移的另一个好处是：契约一旦变化（新增属性、改必填），这份测试会跟着变，
 * 而不是继续验证一份过期的期望。
 *
 * `route_config` 在迁移里是 `$lowcode$ … $lowcode$` 的 dollar-quoted 串，
 * 一种方言上是 `jsonb`、另一种是 TEXT —— 这里按 TEXT 建表，
 * `LowcodeContractResolver` 自己会 `JSON.parse`（见 `lowcode-contract.ts`）。
 */
const MIGRATION = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../lib/system/user/src/main/resources/db/migration'
    + '/R__lowcode_runtime_contract_lib_biz_system_user.sql',
)

/** 从迁移 SQL 里取出某个 `contract_key` 的 `route_config` 原文。 */
export function lowcodeContractJsonOf(contractKey: string): string {
  const sql = readFileSync(MIGRATION, 'utf8')
  const marker = `('${contractKey}',`
  const tupleStart = sql.indexOf(marker)
  if (tupleStart < 0) {
    throw new Error(`迁移里找不到契约 ${contractKey}`)
  }
  const open = sql.indexOf('$lowcode$', tupleStart)
  if (open < 0) {
    throw new Error(`契约 ${contractKey} 的 route_config 不是 dollar-quoted 串`)
  }
  const close = sql.indexOf('$lowcode$', open + '$lowcode$'.length)
  if (close < 0) {
    throw new Error(`契约 ${contractKey} 的 route_config 没有闭合`)
  }
  return sql.slice(open + '$lowcode$'.length, close)
}

/** 写入一行契约（`target_module` 取真迁移里的 `:lib:system:user`）。 */
export async function insertLowcodeContract(
  db: Db,
  contractKey = 'MODEL:systemDept',
): Promise<void> {
  await query(db, 
    `INSERT INTO lowcode_runtime_contract (contract_key, target_module, route_config, contract_config)
     VALUES (?, ?, ?, NULL)`,
    [contractKey, ':lib:system:user', lowcodeContractJsonOf(contractKey)],
  )
}
