import { Database } from 'bun:sqlite'
import type { Database as HostDatabase } from '@zjarlin/plugin-sdk/backend'

/**
 * 测试用内存库：低代码后端只用到 `query`，这里用 Bun 内置 SQLite 兜住
 * 「有返回列＝读、无返回列＝写」两种形状。测试不拖进宿主运行时产物
 * （`tgm-runtime.mjs` 是壳的构建物，包内不该复制一份）。
 */
export function memoryDatabase(): HostDatabase & { close(): void } {
  const db = new Database(':memory:')
  return {
    async query<T>(sql: string, values: readonly (string | number | Uint8Array | null)[] = []) {
      const statement = db.prepare(sql)
      const params = values as never[]
      if (statement.columns.length === 0) {
        statement.run(...params)
        return [] as T[]
      }
      return statement.all(...params) as T[]
    },
    close() { db.close() },
  }
}
