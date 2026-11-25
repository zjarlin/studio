import { mkdir, open, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

import type { SqlJsDatabaseLike } from './sqlite.ts'
import { exportSqliteDatabase } from './sqlite.ts'

/**
 * sql.js 内存库的**文件落盘**：只有 Node / Bun 形态用得到。
 *
 * ## 为什么它必须与迁移算法分居两个文件
 *
 * `sqlite.ts` 要保持**运行时中立**：迁移算法本身不认文件系统，浏览器验收夹具、
 * 内存库形态与契约测试都直接 `import { migrateSqlite }` 跑完整迁移链。
 * 而落盘要用 `node:fs/promises`，构建器会把它标注成「externalized for browser
 * compatibility」——**模块能加载、调用点变 `undefined`**，于是缺陷只在真正写入时才炸。
 *
 * 实测口径（okm252，Vite 8 / rolldown）：拆分前
 * `vite build` 对 `system-database/backend/sqlite.ts` 报
 * `node:fs/promises` 与 `node:path` 两条 externalized；拆分后该文件为 0 条。
 *
 * 判据是「浏览器里有没有第二份实现」——没有。浏览器侧持久化是
 * `BrowserRuntime.export()` 给字节、调用方存 IndexedDB，根本不经过文件系统。
 * 所以这里不是兼容层，只是把只在服务端成立的那一步挪出去。
 */

/**
 * 原子写回 sql.js 数据库文件。
 * 导出或写入失败不会覆盖原文件，成功后才用临时文件替换目标。
 */
export async function persistSqliteFileAtomically(
  database: SqlJsDatabaseLike,
  location: string,
): Promise<void> {
  const bytes = exportSqliteDatabase(database)
  const directory = dirname(location)
  await mkdir(directory, { recursive: true })
  const temporaryFile = `${location}.${process.pid}.${Date.now()}.tmp`
  const handle = await open(temporaryFile, 'wx')
  try {
    await handle.writeFile(bytes)
    await handle.sync()
  } finally {
    await handle.close()
  }

  try {
    await rename(temporaryFile, location)
  } catch (error) {
    await rm(temporaryFile, { force: true })
    throw error
  }
}
