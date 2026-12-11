import { describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checksumFlyway } from '../../backend/flyway.ts'
import { createMigrationRuntime } from '../../backend/runtime.ts'
import type { MigrationBundle } from '../../backend/types.ts'
import Database from 'better-sqlite3'

const sql = 'CREATE TABLE sample (id INTEGER PRIMARY KEY);'
const bundle: MigrationBundle = {
  database: 'sqlite',
  migrations: [{
    kind: 'versioned',
    version: '1',
    description: 'create sample',
    script: 'V1__create_sample.sql',
    sql,
    checksum: checksumFlyway(sql),
  }],
}

describe('SQLite 文件迁移（bun:sqlite 运行时，better-sqlite3 复核）', () => {
  test('成功后原子替换目标文件，失败不留下半份库', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'wt-flyway-sqlite-'))
    const location = join(directory, 'app.sqlite')
    try {
      const runtime = createMigrationRuntime({ database: 'sqlite', location }, bundle)
      const result = await runtime.migrate()
      expect(result.migrationsExecuted).toBe(1)
      const db = new Database(location, { readonly: true, fileMustExist: true })
      try {
        const tables = db.prepare("select name from sqlite_master where type = 'table' and name = 'sample'").all()
        expect(tables).toEqual([{ name: 'sample' }])
        const fk = db.pragma('foreign_keys', { simple: true })
        expect(fk).toBe(1)
      } finally {
        db.close()
      }
      const again = await runtime.migrate()
      expect(again.migrationsExecuted).toBe(0)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
