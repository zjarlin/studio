import { describe, expect, test } from 'bun:test'
import { principal } from '@zjarlin/platform-http-contract/shared'
import { DDL_PERMISSION, READ_PERMISSION, WRITE_PERMISSION } from '../backend/execute.ts'
import { grantedOf } from '../backend/service/sql-workbench-service.ts'

/**
 * 「谁能用工作台」的判据。
 *
 * 这条判据错在两个方向都**看不见**：
 *
 * - 太严：超管打开页面看到「没有权限」，而日志里是一条 403 —— 会被当成配置问题查半天。
 * - 太松：普通账号能 `drop table`，而它的症状要等到某天数据没了。
 *
 * 真实快照（2026-12 在 `:48080` 登录取到的）：
 *
 * ```
 * permissions: ['*:*']              ← 登录快照（system-auth 的 LEGACY_LOGIN_WILDCARD）
 * roles:       ['super_admin', ...]
 * ```
 *
 * 注意**没有** `*:*:*`：那是 `snapshotPermissions()` 给旧客户端补的另一个字面值，
 * 两条路径都可能出现。而 `hasAnyGrant()` 是 `Set.has` 的精确匹配 —— 所以
 * 「要求某个权限码」在超管身上为假。这条用例把三个字面量都钉住。
 */

const wildcardOf = (permissions: string[]) => principal({ userId: 1, permissions })

describe('超管：两个字面通配符都认', () => {
  test("permissions: ['*:*'] 放行三个权限点（登录快照就是这个形状）", () => {
    const admin = wildcardOf(['*:*'])
    expect(grantedOf(admin, READ_PERMISSION)).toBe(true)
    expect(grantedOf(admin, WRITE_PERMISSION)).toBe(true)
    expect(grantedOf(admin, DDL_PERMISSION)).toBe(true)
  })

  test("permissions: ['*:*:*'] 同样放行（旧客户端补的那一个）", () => {
    const legacy = wildcardOf(['*:*:*'])
    expect(grantedOf(legacy, READ_PERMISSION)).toBe(true)
    expect(grantedOf(legacy, DDL_PERMISSION)).toBe(true)
  })

  test('只有 super_admin 角色、没有通配符也放行', () => {
    const byRole = principal({ userId: 1, permissions: [], roles: ['super_admin'] })
    expect(grantedOf(byRole, DDL_PERMISSION)).toBe(true)
  })

  /**
   * `hasAnyGrant()` 是精确匹配 —— 这条用例是该事实的**反证**。
   *
   * 它如果哪天变真了（有人给 `hasAnyGrant` 加了模式匹配），本包可以简化；
   * 但在那之前，「只判 required」的实现会让超管什么都做不了。
   */
  test('平台 hasAnyGrant 对超管快照为假（所以本包不能只判 required）', async () => {
    const { hasAnyGrant } = await import('@zjarlin/platform-http-contract/shared')
    const admin = wildcardOf(['*:*'])
    expect(hasAnyGrant(admin, [READ_PERMISSION])).toBe(false)
    // 而本包的判据为真 —— 两者不是重复实现，是补上「字面通配符」这一档。
    expect(grantedOf(admin, READ_PERMISSION)).toBe(true)
  })
})

describe('普通账号：精确权限码，三个层级互不隐含', () => {
  test('只有 read 时不能写、不能 DDL', () => {
    const reader = wildcardOf([READ_PERMISSION])
    expect(grantedOf(reader, READ_PERMISSION)).toBe(true)
    expect(grantedOf(reader, WRITE_PERMISSION)).toBe(false)
    expect(grantedOf(reader, DDL_PERMISSION)).toBe(false)
  })

  test('只有 write 时**不**隐含 DDL（改数据 ≠ 改结构）', () => {
    const writer = wildcardOf([WRITE_PERMISSION])
    expect(grantedOf(writer, WRITE_PERMISSION)).toBe(true)
    expect(grantedOf(writer, DDL_PERMISSION)).toBe(false)
  })

  test('空权限 → 全不放行', () => {
    const nobody = wildcardOf([])
    for (const permission of [READ_PERMISSION, WRITE_PERMISSION, DDL_PERMISSION]) {
      expect(grantedOf(nobody, permission)).toBe(false)
    }
  })

  /**
   * 前缀通配符**不**成立。
   *
   * `system:dbx:*` 是很多人以为「既然 `*:*` 能用，那这个也行」的写法。它不是：
   * 判据是**字面**相等。这条用例是为了让「哪天有人想加模式匹配」这件事必须
   * 显式改这里，而不是悄悄生效。
   */
  test('`system:dbx:*` 这类前缀通配符不放行', () => {
    expect(grantedOf(wildcardOf(['system:dbx:*']), READ_PERMISSION)).toBe(false)
    expect(grantedOf(wildcardOf(['system:*']), DDL_PERMISSION)).toBe(false)
  })
})
