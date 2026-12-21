import { afterEach, describe, expect, test } from 'bun:test'
import type { RequestClient, RequestOptions } from '@zjarlin/http/contract'
import { HttpConfigCenterManagementServiceImpl } from '../shared/api.ts'
import { DatabaseConfigCenter, type ConfigCenterDb } from '../backend/infra-config/service.ts'

const previousValues = new Map<string, string | undefined>()

test('管理页读配置目录，首次覆盖走新增，再次保存按原 id 更新，恢复只删除覆盖记录', async () => {
  const requests: RequestOptions[] = []
  const id = '9223372036854775806'
  const builtin = { key: 'LOG_LEVEL', value: 'info', builtin: true, deletable: false, description: '' }
  const request = {
    async get(options: RequestOptions) {
      requests.push(options)
      return [builtin]
    },
    async post(options: RequestOptions) {
      requests.push(options)
      return { ...options.data as object, id }
    },
    async put(options: RequestOptions) {
      requests.push(options)
      return 1
    },
    async delete(options: RequestOptions) {
      requests.push(options)
      return true
    },
  } as RequestClient
  const service = new HttpConfigCenterManagementServiceImpl(request)
  expect(await service.list()).toEqual([builtin])
  const created = await service.save({ key: builtin.key, value: 'warn', description: '日志' })
  expect(created).toMatchObject({ id, deletable: true, value: 'warn' })
  const updated = await service.save({ ...created, value: 'error' })
  expect(updated).toMatchObject({ id, value: 'error', description: '日志' })
  await service.remove(id)
  expect(requests.map(item => item.url)).toEqual([
    '/system/config-center', '/infra/config/create', '/infra/config/update', '/infra/config/delete',
  ])
  expect(requests[1]?.data).toMatchObject({ category: 'env', visible: true, deletable: true })
  expect(requests[1]?.data).not.toHaveProperty('id')
  expect(requests[2]?.data).toMatchObject({ id, category: 'env', key: 'LOG_LEVEL' })
  expect(requests[3]?.params).toEqual({ id })
})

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
    queries: (() => ({ list: async () => rows })) as unknown as ConfigCenterDb['queries'],
  }
  return new DatabaseConfigCenter(db)
}

describe('DatabaseConfigCenter', () => {
  test('配置中心的值原样返回，空字符串也是显式配置', async () => {
    const center = centerWith([
      { key: 'MINIO_ENDPOINT', value: '' , category: 'env', visible: true },
    ])

    expect(await center.getEnv('MINIO_ENDPOINT')).toBe('')
  })

  test('配置中心没有这个键时返回 undefined，不回退进程环境', async () => {
    // 回退会让「库里没配」与「环境里有」在同一个签名上不可区分；合并进程环境
    // 是 `Env` 的职责（`applyConfigCenterRuntime` 以进程环境为基底）。
    setEnvironment('STORAGE_PATH', '/srv/storage')
    const center = centerWith([])

    expect(await center.getEnv('STORAGE_PATH')).toBeUndefined()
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
      queries: (() => ({ list: async () => { throw new Error('no such table') } })) as unknown as ConfigCenterDb['queries'],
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

  test('隐藏的配置行不参与读取', async () => {
    setEnvironment('MINIO_BUCKET', 'env-bucket')
    const center = centerWith([
      { key: 'MINIO_BUCKET', value: 'hidden-bucket', category: 'env', visible: false },
    ])

    // 隐藏行的值是「已被管理员关掉的配置」，不是「没配」—— 但它对读取方不可见，
    // 所以单键与全量都必须拿不到它；进程环境由 `Env` 作为基底提供。
    expect(await center.getEnv('MINIO_BUCKET')).toBeUndefined()
    expect(await center.listEnv()).toEqual({})
  })
})

test('敏感键留空保存时不发送 value，由后端保留旧值；显式空串才写空', async () => {
  const requests: RequestOptions[] = []
  const request = {
    async put(options: RequestOptions) {
      requests.push(options)
      return 1
    },
  } as RequestClient
  const service = new HttpConfigCenterManagementServiceImpl(request)
  const kept = await service.save({
    id: '12', key: 'EXAMPLE_API_KEY', description: '示例服务 API Key',
  })
  expect(kept).toMatchObject({ id: '12', key: 'EXAMPLE_API_KEY' })
  expect(requests[0]?.data).not.toHaveProperty('value')
  expect(requests[0]?.data).toMatchObject({ key: 'EXAMPLE_API_KEY', remark: '示例服务 API Key', visible: true })

  await service.save({ id: '12', key: 'EXAMPLE_API_KEY', value: 'sk-new', description: '' })
  expect(requests[1]?.data).toMatchObject({ value: 'sk-new' })
})
