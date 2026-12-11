import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import { TenantSiteService, normalizeTenantWebsite } from '../backend/index.ts'
import { query, type TenantDatabase, insertTenant, openTenantSqlite, seedTenantDatabase } from './support/database.ts'

/**
 * `GET /system/tenant/get-by-website` 的**真 sql.js 库**测试。
 *
 * 这条端点匿名可访问，所以它的输入校验就是对外承诺：归一顺序（先 trim、
 * 再 lowercase、再去尾部点、最后判空）、非法字符、长度上限、以及
 * 「命中零行回 null / 命中多行 409」三种出口。
 *
 * 每条断言对着 `TenantSiteResolver.kt` 的一行 + 182 上的实测
 * （`/tmp/probe/tenant-probe*.py` 的 `get-by-website` 组）。
 */

const opened: TenantDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly db: Db; readonly site: TenantSiteService }> {
  const opened0 = await openTenantSqlite()
  opened.push(opened0)
  const db = opened0.db
  await seedTenantDatabase(db)
  return { db, site: new TenantSiteService(db) }
}

/** 归一函数的纯函数断言（不碰库）。 */
function normalized(website: string): string {
  return normalizeTenantWebsite(website)
}

/** 断一次部析抛平台错误并带指定文案。 */
async function expectRejected(run: () => Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await run()
  } catch (error) {
    thrown = error
  }
  expect(isPlatformError(thrown)).toBe(true)
  expect((thrown as Error).message).toBe(message)
}

describe('normalizeTenantWebsite：trim → lowercase → 去一个尾部点 → 判空 → 判非法', () => {
  test('顺序：先归一后判空（`.` 报「不能为空」而不是「格式错误」）', () => {
    // `?website=.` 在 182 上与 `?website=` 报**同一句话**，说明 `removeSuffix`
    // 在空判之前。把顺序写反会让 `.` 变成「格式错误」——两句话在前端是两种提示。
    expect(() => normalized('.')).toThrow('请求参数 website 不能为空')
    expect(() => normalized('')).toThrow('请求参数 website 不能为空')
    expect(() => normalized('   ')).toThrow('请求参数 website 不能为空')
  })

  test('trim + lowercase + 去掉**一个**尾部点', () => {
    expect(normalized('PROBE.Example.Test.')).toBe('probe.example.test')
    expect(normalized('  probe.example.test  ')).toBe('probe.example.test')
    // `removeSuffix(".")` 只去一个：`a..` → `a.`（那个点留在结果里，于是它与库里的
    // `a.` 匹配、不会匹配 `a`）。这是既有行为，不「顺手修好」——
    // 修好等于让用户的配置笔误变成「登进了对的租户」。
    expect(normalized('a..')).toBe('a.')
    // 大写用 `toLowerCase()`（locale 不敏感），不是 `toLocaleLowerCase()`：
    // 后者在土耳其语环境把 `I` 变成 `ı`。
    expect(normalized('IIIII')).toBe('iiiii')
  })

  test('`/` `?` `#` 是 400', () => {
    for (const website of ['a/b', 'a?b', 'a#b', '/', '?', '#']) {
      expect(() => normalized(website)).toThrow('请求参数 website 格式错误')
    }
  })

  test('含空白 / 控制字符是 400', () => {
    for (const website of ['a b', 'a\tb', 'a\nb', 'a\u0000b', 'a\u007fb']) {
      expect(() => normalized(website)).toThrow('请求参数 website 格式错误')
    }
    // 前后空白是 trim 掉、**不是** 400（归一在判非法之前）。
    expect(normalized('  a  ')).toBe('a')
  })

  test('长度 > 512 是 400，恰好 512 收', () => {
    expect(normalized('a'.repeat(512))).toHaveLength(512)
    expect(() => normalized('a'.repeat(513))).toThrow('请求参数 website 格式错误')
  })
})

describe('resolve：命中 / 不命中 / 冲突', () => {
  test('大小写与尾部点都归一的输入命中同一行', async () => {
    const { site } = await harness()
    expect(await site.resolve('probe.example.test')).toEqual({ id: '2001', name: '天津北玻' })
    expect(await site.resolve('PROBE.Example.Test.')).toEqual({ id: '2001', name: '天津北玻' })
    expect(await site.resolve('  probe.example.test  ')).toEqual({ id: '2001', name: '天津北玻' })
  })

  test('归一后的**非空**输入没有匹配时回 null（HTTP 200 + data: null）', async () => {
    const { site } = await harness()
    // 不是 404：登录页会先按域名找租户，找不到就退回默认登录。
    expect(await site.resolve('nobody.test')).toBeNull()
    expect(await site.resolve('a..')).toBeNull()
  })

  test('`status` 不是 1 的租户不参与匹配', async () => {
    const { db, site } = await harness()
    // 2002 的 `status = 9`（停用），它的站点 `conflict.test` 不该被单独命中；
    // 2001 也有 `conflict.test`，于是只剩一行。
    expect(await site.resolve('conflict.test')).toEqual({ id: '2001', name: '天津北玻' })
    // 把 2001 也停用之后就没有匹配了。
    await query(db, 'UPDATE system_tenant SET status = 0 WHERE id = 2001')
    expect(await site.resolve('conflict.test')).toBeNull()
  })

  test('`expire_time` 已过期（非 null 且早于当前时间）的租户不参与匹配', async () => {
    const { db, site } = await harness()
    // 2001 的 `expire_time` 是 `2099-02-19`（未过期）→ 命中。
    expect(await site.resolve('probe.example.test')).not.toBeNull()
    await query(db, "UPDATE system_tenant SET expire_time = '2020-01-01 00:00:00' WHERE id = 2001")
    expect(await site.resolve('probe.example.test')).toBeNull()
    // `expire_time IS NULL` 表示**永久有效**（不是「已过期」）。
    await query(db, 'UPDATE system_tenant SET status = 1, expire_time = NULL WHERE id = 2003')
    await query(db, "UPDATE system_tenant SET websites = '[\"forever.test\"]' WHERE id = 2003")
    expect(await site.resolve('forever.test')).toEqual({ id: '2003', name: '空站点租户' })
  })

  test('两行同时命中 → 409 业务错误（HTTP 恒 200、`body.code = 409`）', async () => {
    const { db, site } = await harness()
    // `conflict.test` 在 2001 与 2002 上都有；把 2002 恢复成启用就是两行命中。
    await query(db, 'UPDATE system_tenant SET status = 1 WHERE id = 2002')
    let thrown: unknown = null
    try {
      await site.resolve('conflict.test')
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe('站点绑定存在冲突')
    // 业务错误不是平台错误：它带 `TENANT_SITE_CONFLICT`（409），由适配器放进信封的
    // `code`，HTTP 状态恒 200。
    expect((thrown as { readonly code?: unknown }).code).toBe(409)
  })

  test('库里的元素也做同一套归一（大小写 / 尾部点 / 两侧空白）', async () => {
    const { db, site } = await harness()
    // Kotlin 的 SQL 是 `lower(rtrim(trim(value), '.'))`，所以库里存 `PROBE.Example.Test.`
    // 也能被 `probe.example.test` 命中。注意 SQL 那边 `rtrim` 去**全部**尾部点，
    // 而入口归一只去一个 —— 两处不对称是现状，照抄。
    await query(db, "UPDATE system_tenant SET websites = '[\"  PROBE.Example.Test.  \"]' WHERE id = 2001",
    )
    expect(await site.resolve('probe.example.test')).toEqual({ id: '2001', name: '天津北玻' })
  })

  test('`websites` 为 null / 坏 JSON 的租户被跳过（不抛错）', async () => {
    const { db, site } = await harness()
    await query(db, 'UPDATE system_tenant SET websites = NULL WHERE id = 2001')
    await query(db, "UPDATE system_tenant SET websites = 'not-json' WHERE id = 2003")
    expect(await site.resolve('probe.example.test')).toBeNull()
    expect(await site.resolve('a')).toBeNull()
  })

  test('整数元素也能匹配（库里存 `[1]` 时 `?website=1` 命中）', async () => {
    const { db, site } = await harness()
    await query(db, "UPDATE system_tenant SET websites = '[1]' WHERE id = 2001")
    expect(await site.resolve('1')).toEqual({ id: '2001', name: '天津北玻' })
  })

  test('空 `websites` 数组不命中任何站点', async () => {
    const { site } = await harness()
    // 2003 的 `websites` 是 `[]`：任何输入（包括空串以外的任意非空值）都不命中它。
    expect(await site.resolve('空站点租户')).toBeNull()
  })

  test('缺参数（空串）→ 400「不能为空」，不是 500', async () => {
    const { site } = await harness()
    await expectRejected(() => site.resolve(''), '请求参数 website 不能为空')
  })

  test('一次命中多行时**只取前两行**判冲突（`MAX_MATCH_COUNT = 2`）', async () => {
    const { db, site } = await harness()
    // 造三行都命中同一个站点：Kotlin 的 `limit(MAX_MATCH_COUNT)` 是 2，
    // 拿到 2 行就判冲突。TS 侧同一个上限，所以三行也只查两行就抛。
    await query(db, 'UPDATE system_tenant SET status = 1, websites = \'["three.test"]\'')
    await insertTenant(db, {
      id: 2010, name: '第四行', status: 1, websites: '["three.test"]', expireTime: null,
    })
    let thrown: unknown = null
    try {
      await site.resolve('three.test')
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe('站点绑定存在冲突')
    expect((thrown as { readonly code?: unknown }).code).toBe(409)
  })
})
