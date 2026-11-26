import { afterEach, describe, expect, test } from 'bun:test'
import { DatabaseConfigCenter, type ConfigCenterDb } from '../backend/service.ts'

const previousValues = new Map<string, string | undefined>()

afterEach(() => {
  for (const [key, value] of previousValues) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  previousValues.clear()
})

function setEnvironment(key: string, value: string) {
  if (!previousValues.has(key)) previousValues.set(key, process.env[key])
  process.env[key] = value
}

function centerWith(rows: readonly Record<string, unknown>[]): DatabaseConfigCenter {
  const db: ConfigCenterDb = {
    queries: (() => ({ list: async () => rows })) as ConfigCenterDb['queries'],
  }
  return new DatabaseConfigCenter(db)
}

describe('DatabaseConfigCenter', () => {
  test('配置中心值覆盖进程环境，空字符串也能显式覆盖', async () => {
    setEnvironment('MINIO_ENDPOINT', 'https://env.example.test')
    const center = centerWith([
      { key: 'MINIO_ENDPOINT', value: '' , category: 'env', visible: true },
    ])

    expect(await center.getEnv('MINIO_ENDPOINT')).toBe('')
  })

  test('配置中心缺少键时回退进程环境', async () => {
    setEnvironment('STORAGE_PATH', '/srv/storage')
    const center = centerWith([])

    expect(await center.getEnv('STORAGE_PATH')).toBe('/srv/storage')
    expect(await center.getEnv('MISSING_CONFIG_CENTER_KEY')).toBeUndefined()
  })

  test('隐藏的配置行不会覆盖进程环境', async () => {
    setEnvironment('MINIO_BUCKET', 'env-bucket')
    const center = centerWith([
      { key: 'MINIO_BUCKET', value: 'hidden-bucket', category: 'env', visible: false },
    ])

    expect(await center.getEnv('MINIO_BUCKET')).toBe('env-bucket')
  })
})
