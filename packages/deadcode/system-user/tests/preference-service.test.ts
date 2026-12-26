import { afterEach, describe, expect, test } from 'bun:test'
import {
  isPlatformError,
  principal,
  type HttpContext,
  type LoginPrincipal,
} from '@zjarlin/platform-http-contract/shared'
import { UserPreferenceService } from '../backend/index.ts'
import { openTestDatabase, query, rows, type TestDatabase } from './support/grm.ts'

const SCHEMA = `
CREATE TABLE system_user_preference (
  user_id INTEGER NOT NULL,
  application TEXT NOT NULL,
  value TEXT NOT NULL,
  update_time TEXT,
  PRIMARY KEY (user_id, application)
);
`

const APP = 'catalog-app-admin'

const ANONYMOUS: HttpContext = { principal: null, visitTenantId: '2002', accessToken: null }

/** principal 字段整体缺失，也是匿名的一种自然来源。 */
const ANONYMOUS_NO_PRINCIPAL: HttpContext = { visitTenantId: '2002', accessToken: null }

function signedIn(userId: number): HttpContext {
  return {
    principal: principal({
      userId,
      userType: 1,
      tenantId: '2002',
      permissions: [],
      roles: [],
    }),
    visitTenantId: '2002',
    accessToken: 'access-token',
  }
}

/** 带主体但 userId 为空/空白：属于身份异常，绝不能回落到匿名共享键。 */
function brokenPrincipal(userId: string): HttpContext {
  return {
    principal: {
      ...principal({ userId: 7, userType: 1, tenantId: '2002', permissions: [], roles: [] }),
      userId,
    } as unknown as LoginPrincipal,
    visitTenantId: '2002',
    accessToken: 'access-token',
  }
}

interface StoredPreference {
  readonly user_id: string | number
  readonly application: string
  readonly value: string
}

describe('UserPreferenceService', () => {
  let handle: TestDatabase | undefined

  afterEach(async () => {
    await handle?.dispose()
    handle = undefined
  })

  async function setup() {
    handle = await openTestDatabase(SCHEMA)
    return { db: handle.db, service: new UserPreferenceService(handle.db) }
  }

  async function stored(db: TestDatabase['db']): Promise<StoredPreference[]> {
    return await rows<StoredPreference>(
      db,
      'SELECT user_id, application, value FROM system_user_preference ORDER BY user_id, application',
    )
  }

  test('未登录（principal 为 null / undefined）共享 user_id = 0 的默认偏好', async () => {
    const { db, service } = await setup()

    expect(await service.load(ANONYMOUS, APP)).toBeNull()

    const value = { themeColor: '#123456' }
    expect(await service.save(ANONYMOUS, APP, value)).toBe(true)
    expect(await service.load(ANONYMOUS, APP)).toEqual(value)

    // 另一台电脑/浏览器同样是匿名：不带主体也能读到同一份默认偏好。
    expect(await service.load(ANONYMOUS_NO_PRINCIPAL, APP)).toEqual(value)

    const saved = await stored(db)
    expect(saved).toHaveLength(1)
    expect(saved[0] && {
      userId: String(saved[0].user_id),
      application: saved[0].application,
      value: JSON.parse(saved[0].value),
    }).toEqual({ userId: '0', application: APP, value })
  })

  test('匿名与登录用户、不同登录用户各自隔离', async () => {
    const { db, service } = await setup()

    expect(await service.save(ANONYMOUS, APP, { who: 'anonymous' })).toBe(true)
    expect(await service.save(signedIn(7), APP, { who: 'seven' })).toBe(true)
    expect(await service.save(signedIn(8), APP, { who: 'eight' })).toBe(true)

    expect(await service.load(ANONYMOUS, APP)).toEqual({ who: 'anonymous' })
    expect(await service.load(signedIn(7), APP)).toEqual({ who: 'seven' })
    expect(await service.load(signedIn(8), APP)).toEqual({ who: 'eight' })

    // 匿名改默认值不影响任何登录用户，登录用户写也不影响匿名。
    await service.save(signedIn(7), APP, { who: 'anonymous' })
    await service.save(ANONYMOUS, APP, { who: 'anonymous-v2' })
    expect(await service.load(ANONYMOUS, APP)).toEqual({ who: 'anonymous-v2' })
    expect(await service.load(signedIn(7), APP)).toEqual({ who: 'anonymous' })
    expect(await service.load(signedIn(8), APP)).toEqual({ who: 'eight' })

    const saved = await stored(db)
    expect(saved.map((row) => ({
      userId: String(row.user_id),
      value: JSON.parse(row.value),
    }))).toEqual([
      { userId: '0', value: { who: 'anonymous-v2' } },
      { userId: '7', value: { who: 'anonymous' } },
      { userId: '8', value: { who: 'eight' } },
    ])
  })

  test('application 与 value 的协议校验不会落库', async () => {
    const { db, service } = await setup()

    for (const application of ['', '   ', 'x'.repeat(129)]) {
      for (const call of [
        () => service.load(ANONYMOUS, application),
        () => service.save(ANONYMOUS, application, {}),
      ]) {
        try {
          await call()
          throw new Error('期望抛错，但调用成功返回了')
        } catch (error) {
          expect(isPlatformError(error)).toBe(true)
          expect(error).toMatchObject({ kind: 'validation', message: '应用标识不能为空' })
        }
      }
    }

    try {
      await service.save(ANONYMOUS, APP, { image: 'x'.repeat(4 * 1024 * 1024) })
      throw new Error('期望抛错，但调用成功返回了')
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      expect(error).toMatchObject({
        kind: 'validation',
        message: '设置内容过大，请缩小图片或减少自定义背景',
      })
    }

    expect(await stored(db)).toEqual([])
  })

  test('存在主体但缺少 userId 抛鉴权错误，绝不回落到匿名共享键', async () => {
    const { db, service } = await setup()
    await service.save(ANONYMOUS, APP, { who: 'default' })

    for (const context of [brokenPrincipal(''), brokenPrincipal('   ')]) {
      for (const call of [
        () => service.load(context, APP),
        () => service.save(context, APP, { who: 'broken' }),
      ]) {
        try {
          await call()
          throw new Error('期望抛错，但调用成功返回了')
        } catch (error) {
          expect(isPlatformError(error)).toBe(true)
          expect(error).toMatchObject({ kind: 'authentication', message: '当前登录身份缺少用户编号' })
        }
      }
    }

    const saved = await stored(db)
    expect(saved.map((row) => ({
      userId: String(row.user_id),
      value: JSON.parse(row.value),
    }))).toEqual([{ userId: '0', value: { who: 'default' } }])
  })

  test('历史坏值（非对象 JSON / 空白）按没有偏好处理', async () => {
    const { db, service } = await setup()
    await query(
      db,
      'INSERT INTO system_user_preference (user_id, application, value, update_time) VALUES (?, ?, ?, ?)',
      ['0', APP, '{broken', '2026-01-01 00:00:00'],
    )
    expect(await service.load(ANONYMOUS, APP)).toBeNull()

    for (const bad of ['[]', '1', 'null', '   ']) {
      await query(
        db,
        'UPDATE system_user_preference SET value = ? WHERE user_id = ? AND application = ?',
        [bad, '0', APP],
      )
      expect(await service.load(ANONYMOUS, APP)).toBeNull()
    }
  })
})
