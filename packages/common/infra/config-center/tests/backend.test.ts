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

  test('全量读取只回库里的可见行，缺表时返回空对象而不是抛错', async () => {
    const center = centerWith([
      { key: 'STORAGE_PATH', value: '/srv/storage', category: 'env', visible: true },
      { key: 'MINIO_BUCKET', value: 'hidden', category: 'env', visible: false },
      { key: 'MINIO_REGION', value: 'cn-north-1', category: 'env' },
    ])

    // 空串是显式配置，必须保留；隐藏行与空键不进结果。
    expect(await center.listEnv()).toEqual({
      STORAGE_PATH: '/srv/storage',
      MINIO_REGION: 'cn-north-1',
    })

    const broken: ConfigCenterDb = {
      queries: (() => ({ list: async () => { throw new Error('no such table') } })) as ConfigCenterDb['queries'],
    }
    expect(await new DatabaseConfigCenter(broken).listEnv()).toEqual({})
  })

  test('同键多行时先出现者赢，与 getEnv 的 id 升序 find 同义', async () => {
    const center = centerWith([
      { key: 'JWT_ISSUER', value: 'first', category: 'env', visible: true },
      { key: 'JWT_ISSUER', value: 'second', category: 'env', visible: true },
    ])

    expect((await center.listEnv()).JWT_ISSUER).toBe('first')
    expect(await center.getEnv('JWT_ISSUER')).toBe('first')
  })

  test('隐藏的配置行不会覆盖进程环境', async () => {
    setEnvironment('MINIO_BUCKET', 'env-bucket')
    const center = centerWith([
      { key: 'MINIO_BUCKET', value: 'hidden-bucket', category: 'env', visible: false },
    ])

    expect(await center.getEnv('MINIO_BUCKET')).toBe('env-bucket')
  })
})
