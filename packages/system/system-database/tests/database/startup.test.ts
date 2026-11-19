import { describe, expect, test } from 'bun:test'
import { runMigrationsBeforeListen } from '../../backend/startup.ts'
import type { MigrationResult } from '../../backend/types.ts'

const migrationResult: MigrationResult = {
  initialVersion: null,
  targetVersion: '1',
  migrationsExecuted: 1,
  executed: ['1'],
}

describe('runMigrationsBeforeListen', () => {
  test('迁移成功后按顺序启动监听', async () => {
    const calls: string[] = []
    const result = await runMigrationsBeforeListen(
      async () => {
        calls.push('migrate')
        return migrationResult
      },
      async () => {
        calls.push('listen')
      },
    )

    expect(calls).toEqual(['migrate', 'listen'])
    expect(result).toBe(migrationResult)
  })

  test('迁移失败时保留原始异常且不启动监听', async () => {
    const failure = new Error('迁移失败')
    let listened = false

    await expect(runMigrationsBeforeListen(
      async () => {
        throw failure
      },
      async () => {
        listened = true
      },
    )).rejects.toBe(failure)

    expect(listened).toBe(false)
  })

  test('监听失败时向调用方暴露原始异常', async () => {
    const failure = new Error('端口已被占用')

    await expect(runMigrationsBeforeListen(
      async () => migrationResult,
      async () => {
        throw failure
      },
    )).rejects.toBe(failure)
  })
})

import { startAfterMigrations, startProductionResources } from '../../backend/startup.ts'

describe('startAfterMigrations', () => {
  test('连接、迁移、监听严格串行', async () => {
    const calls: string[] = []
    const connection = { name: 'database' }
    const server = { name: 'server' }

    const result = await startAfterMigrations({
      connect: async () => {
        calls.push('connect')
        return connection
      },
      migrate: async () => {
        calls.push('migrate')
        return migrationResult
      },
      prepare: async () => {
        calls.push('prepare')
      },
      listen: async () => {
        calls.push('listen')
        return server
      },
    })

    expect(calls).toEqual(['connect', 'migrate', 'prepare', 'listen'])
    expect(result).toEqual({ migration: migrationResult, server })
  })

  test('迁移失败时不调用监听', async () => {
    const calls: string[] = []

    await expect(startAfterMigrations({
      connect: async () => {
        calls.push('connect')
        return {}
      },
      migrate: async () => {
        calls.push('migrate')
        throw new Error('迁移失败')
      },
      listen: async () => {
        calls.push('listen')
        return {}
      },
    })).rejects.toThrow('迁移失败')

    expect(calls).toEqual(['connect', 'migrate'])
  })
})

describe('startProductionResources', () => {
  test('迁移完成后才打开业务连接并交给监听装配方', async () => {
    const calls: string[] = []
    const connection = { name: 'database' }
    const server = { name: 'server' }

    const result = await startProductionResources(
      {
        database: 'sqlite',
        migrate: async () => {
          calls.push('migrate')
          return migrationResult
        },
        status: async () => {
          throw new Error('本用例不查询迁移状态')
        },
      },
      async () => {
        calls.push('connect')
        return connection
      },
      async (value) => {
        calls.push('listen')
        expect(value).toBe(connection)
        return server
      },
    )

    expect(calls).toEqual(['migrate', 'connect', 'listen'])
    expect(result).toEqual({ migration: migrationResult, connection, server })
  })

  test('业务连接建立后先执行安全初始化再监听', async () => {
    const calls: string[] = []
    const connection = { name: 'database' }
    await startProductionResources(
      {
        database: 'sqlite',
        migrate: async () => {
          calls.push('migrate')
          return migrationResult
        },
        status: async () => {
          throw new Error('本用例不查询迁移状态')
        },
      },
      async () => {
        calls.push('connect')
        return connection
      },
      async () => {
        calls.push('listen')
        return {}
      },
      async (value) => {
        calls.push('prepare')
        expect(value).toBe(connection)
      },
    )
    expect(calls).toEqual(['migrate', 'connect', 'prepare', 'listen'])
  })

  test('迁移失败时不打开业务连接', async () => {
    const failure = new Error('迁移失败')
    let connected = false

    await expect(startProductionResources(
      {
        database: 'sqlite',
        migrate: async () => {
          throw failure
        },
        status: async () => {
          throw new Error('本用例不查询迁移状态')
        },
      },
      async () => {
        connected = true
        return {}
      },
      async () => {
        throw new Error('本用例不应监听')
      },
    )).rejects.toBe(failure)

    expect(connected).toBe(false)
  })
})
