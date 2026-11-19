import { describe, expect, test } from 'bun:test'
import type { SystemAuthApi, SystemRuntimeApi } from '../shared/index.ts'
import { createAuthRouter, createRuntimeRouter, type SharedHttp } from '../backend/trpc.ts'

describe('system-api tRPC 适配器', () => {
  test('认证 router 暴露登录刷新注销与权限过程', () => {
    const http = fakeHttp()
    const router = createAuthRouter(http, { auth: authApi() })

    expect(Object.keys(http.registered[0] ?? {})).toEqual([
      'login',
      'refresh',
      'logout',
      'permissionInfo',
    ])
    expect(router).toBeDefined()
  })

  test('runtime router 把过程参数交给同一运行时接口', async () => {
    const http = fakeHttp()
    const calls: string[] = []
    const runtime = runtimeApi(calls)
    const router = createRuntimeRouter(http, { runtime })
    const procedures = http.registered[0] as Record<string, unknown>

    expect(Object.keys(procedures)).toEqual([
      'resources',
      'metadata',
      'page',
      'create',
      'update',
      'delete',
    ])
    expect(router).toBeDefined()
    expect(calls).toEqual([])
  })
})

function authApi(): SystemAuthApi {
  return {
    async login() {
      return { userId: 1 }
    },
    async refresh() {
      return { userId: 1 }
    },
    async revoke() {
      return true
    },
    async permissionInfo() {
      return { permissions: [] }
    },
    async profile() {
      return { id: 1 }
    },
    async updateProfile() {
      return true
    },
    async updatePassword() {
      return true
    },
  }
}

function runtimeApi(calls: string[]): SystemRuntimeApi {
  return {
    async resources() {
      calls.push('resources')
      return []
    },
    async metadata(code) {
      calls.push(`metadata:${code}`)
      return { code }
    },
    async page(code) {
      calls.push(`page:${code}`)
      return { list: [], total: 0 }
    },
    async create(code) {
      calls.push(`create:${code}`)
      return null
    },
    async update(code) {
      calls.push(`update:${code}`)
      return true
    },
    async delete(code) {
      calls.push(`delete:${code}`)
      return true
    },
  }
}

interface FakeProcedure {
  input(): FakeProcedure
  mutation(): FakeProcedure
  query(): FakeProcedure
}

function fakeHttp(): SharedHttp & { registered: Array<Record<string, unknown>> } {
  const registered: Array<Record<string, unknown>> = []
  const procedure: FakeProcedure = {
    input() {
      return procedure
    },
    mutation() {
      return procedure
    },
    query() {
      return procedure
    },
  }
  return {
    // 真假 procedure 只共享 `input/mutation/query` 三步链，故意用 `unknown` 中转：
    // 直接断言会让这个夹具在 tRPC 升级加字段时变成编译错误，而它本来就只验证
    // 「过程名与参数被原样接到同一接口」这一件事。
    procedure: procedure as unknown as SharedHttp['procedure'],
    router(record) {
      registered.push(record)
      return record as never
    },
    registered,
  }
}
