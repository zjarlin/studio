import { describe, expect, test } from 'bun:test'
import { parseMigrationCliCommand, runMigrationCli } from '../../backend/cli.ts'
import type {
  MigrationAnalysis,
  MigrationResult,
  MigrationRuntime,
} from '../../backend/types.ts'

const migrateResult: MigrationResult = {
  initialVersion: null,
  targetVersion: '20261208.100000',
  migrationsExecuted: 1,
  executed: ['20261208.100000'],
}

const statusResult: MigrationAnalysis = {
  pending: [],
  missing: [],
  future: [],
}

function runtimeOf(overrides: Partial<MigrationRuntime> = {}): MigrationRuntime {
  return {
    database: 'postgres',
    migrate: async () => migrateResult,
    status: async () => statusResult,
    ...overrides,
  }
}

describe('parseMigrationCliCommand', () => {
  test('接受 migrate 与 status', () => {
    expect(parseMigrationCliCommand(['migrate'])).toBe('migrate')
    expect(parseMigrationCliCommand(['status'])).toBe('status')
  })

  test('拒绝缺失、未知与多余参数', () => {
    expect(() => parseMigrationCliCommand([])).toThrow('用法：<migrate|status>')
    expect(() => parseMigrationCliCommand(['deploy'])).toThrow('用法：<migrate|status>')
    expect(() => parseMigrationCliCommand(['migrate', '--force'])).toThrow('用法：<migrate|status>')
  })

  test('使用宿主传入的用法文案', () => {
    expect(() => parseMigrationCliCommand([], '用法：bun cli.ts <migrate|status>'))
      .toThrow('用法：bun cli.ts <migrate|status>')
  })
})

describe('runMigrationCli', () => {
  test('migrate 只调用 migrate 并输出 JSON', async () => {
    const calls: string[] = []
    let output = ''
    await runMigrationCli(
      ['migrate'],
      runtimeOf({
        migrate: async () => {
          calls.push('migrate')
          return migrateResult
        },
        status: async () => {
          calls.push('status')
          return statusResult
        },
      }),
      { write: (value) => { output = value } },
    )

    expect(calls).toEqual(['migrate'])
    expect(output.endsWith('\n')).toBe(true)
    expect(JSON.parse(output)).toEqual(migrateResult)
  })

  test('status 只调用 status 并输出 JSON', async () => {
    const calls: string[] = []
    let output = ''
    await runMigrationCli(
      ['status'],
      runtimeOf({
        migrate: async () => {
          calls.push('migrate')
          return migrateResult
        },
        status: async () => {
          calls.push('status')
          return statusResult
        },
      }),
      { write: (value) => { output = value } },
    )

    expect(calls).toEqual(['status'])
    expect(JSON.parse(output)).toEqual(statusResult)
  })

  test('参数错误时不触碰运行时', async () => {
    let called = false
    await expect(runMigrationCli(
      ['migrate', '--force'],
      runtimeOf({
        migrate: async () => {
          called = true
          return migrateResult
        },
      }),
    )).rejects.toThrow('用法：<migrate|status>')
    expect(called).toBe(false)
  })
})
