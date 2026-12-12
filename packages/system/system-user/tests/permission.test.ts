import { afterEach, describe, expect, test } from 'bun:test'
import { isPlatformError, principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { NOT_HANDLED, type HttpPlugin } from '@zjarlin/platform-http/backend'
import { isBusinessError } from '@zjarlin/system-api/backend'
import {
  parseRoleDataScopeCommand,
  parseRoleMenuCommand,
  parseUserRoleCommand,
  PermissionService,
  permissionHttpPlugin,
} from '../backend/index.ts'
import {
  openPermissionSqlite,
  roleDataScopeOf,
  roleMenuRowsOf,
  roleUpdateTimeOf,
  ROLE_155_MENUS_JVM_ORDER,
  ROLE_155_MENUS_PHYS,
  ROLE_2_MENUS_PHYS,
  seedPermissionDatabase,
  userRoleRowsOf,
  userUpdateTimeOf,
  type PermissionDatabase,
} from './support/permission.ts'

/**
 * `/system/permission` 五条端点的行为断言。
 *
 * 每一条期望值都来自 182 真容器（JVM `:48095` / 库 `wt_user_probe`，2026-12-07）
 * 的实测响应或落库内容 —— 不是从 Kotlin 源码推的。凡是「直觉上应该更合理」
 * 的地方，用例里都显式写了为什么不改（迁移的判据是「同一请求两端同结果」）。
 *
 * 数据库是真的 sql.js（`openPermissionSqlite`），服务是真的 `PermissionService`，
 * 所以断言覆盖「SQL 语句 + 参数绑定 + 落库结果」三段，而不是只测内存逻辑。
 */

const SIGNED_IN: HttpContext = {
  principal: principal({
    userId: 1,
    userType: 1,
    tenantId: '2002',
    permissions: [],
    roles: ['super_admin'],
  }),
  visitTenantId: '2002',
  accessToken: 'access-token',
}

/**
 * 不带租户头（超级管理员视角）。
 *
 * 必须把 `principal.tenantId` **也**置空：`visitTenantIdOf()` 的实现是
 * `context.visitTenantId ?? context.principal?.tenantId ?? null` —— 只把
 * `visitTenantId` 写成 `null` 时它会回落到主体上那个 2002，于是这条用例
 * 静默变成「与 SIGNED_IN 完全一样」，而 `null` 那一支（不过滤租户）永远测不到。
 */
const NO_TENANT: HttpContext = {
  principal: principal({ userId: 1, userType: 1, tenantId: null, permissions: [], roles: [] }),
  visitTenantId: null,
  accessToken: 't',
}

const databases: PermissionDatabase[] = []

async function open(): Promise<{ db: PermissionDatabase; service: PermissionService; app: HttpPlugin }> {
  const db = await openPermissionSqlite()
  databases.push(db)
  await seedPermissionDatabase(db.db)
  const service = new PermissionService(db.db)
  return { db, service, app: permissionHttpPlugin(service) }
}

afterEach(async () => {
  for (const db of databases.splice(0)) {
    await db.dispose()
  }
})

/** 把抛出来的错误归一成 `{ kind | code, message }`，业务码与 400 都认得。 */
async function rejectionOf(promise: Promise<unknown>): Promise<{ kind: string; message: string }> {
  try {
    await promise
  } catch (error) {
    if (isBusinessError(error)) return { kind: `business:${error.code}`, message: error.message }
    if (isPlatformError(error)) return { kind: error.kind, message: error.message }
    throw error
  }
  throw new Error('期望抛错，但调用成功返回了')
}

async function call(
  app: HttpPlugin,
  path: string,
  init: {
    method?: string
    query?: string
    context?: HttpContext
    raw?: string
    contentType?: string | null
  } = {},
): Promise<unknown | typeof NOT_HANDLED> {
  const url = `http://localhost/admin-api${path}${init.query === undefined ? '' : `?${init.query}`}`
  const headers: Record<string, string> = {}
  // `'contentType' in init` 而不是 `?? `：`?? ` 会把显式的 `null`（「故意不发
  // Content-Type」）当成「没传」，于是那一条用例静默退化成「正常发 JSON」。
  const contentType = 'contentType' in init
    ? init.contentType
    : (init.raw === undefined ? null : 'application/json')
  if (contentType !== null && contentType !== undefined) headers['content-type'] = contentType
  const request = new Request(url, {
    method: init.method ?? 'GET',
    headers,
    ...(init.raw === undefined ? {} : { body: init.raw }),
  })
  return app.handle({
    request,
    path,
    query: new URL(request.url).searchParams,
    context: init.context ?? SIGNED_IN,
  })
}

describe('路由表', () => {
  test('五条，方法/路径与 Kotlin installPermissionEndpoints 逐条一致', async () => {
    const { app } = await open()
    // `summary` / `tags` 是接口文档元数据（卡片标题与分栏）；路径、方法、顺序不动。
    expect(app.routes).toEqual([
      {
        method: 'GET',
        path: '/system/permission/list-role-menus',
        summary: '查询角色已授权的菜单编号',
        tags: ['授权'],
      },
      {
        method: 'GET',
        path: '/system/permission/list-user-roles',
        summary: '查询用户已授权的角色编号',
        tags: ['授权'],
      },
      {
        method: 'POST',
        path: '/system/permission/assign-role-menu',
        summary: '为角色分配菜单权限',
        tags: ['授权'],
      },
      {
        method: 'POST',
        path: '/system/permission/assign-role-data-scope',
        summary: '为角色分配数据范围',
        tags: ['授权'],
      },
      {
        method: 'POST',
        path: '/system/permission/assign-user-role',
        summary: '为用户分配角色',
        tags: ['授权'],
      },
    ])
  })
})

describe('list-role-menus', () => {
  test('role 155 的 37 条按 HashSet 遍历序返回，与 JVM 逐字节一致', async () => {
    const { service } = await open()
    // 断言的是**抄下来的 JVM 响应**，不是 `javaHashSetOrder(输入)` ——
    // 两边都用同一份算法时，「算法错了」在用例里看不出来。
    expect(await service.listRoleMenuIds(SIGNED_IN, '155')).toEqual(ROLE_155_MENUS_JVM_ORDER)
  })

  test('顺序不是升序、也不是插入序', async () => {
    const { service } = await open()
    const actual = await service.listRoleMenuIds(SIGNED_IN, '155')
    expect(actual).not.toEqual([...ROLE_155_MENUS_PHYS].sort())
    expect(actual).not.toEqual([...ROLE_155_MENUS_PHYS])
  })

  test('role 2 的 204 条：204 > 192 让容量连翻两次到 512', async () => {
    const { service } = await open()
    const actual = await service.listRoleMenuIds(SIGNED_IN, '2')
    expect(actual).toHaveLength(204)
    // 容量 512 的证据：`2083` 与 `1059` 的扩散哈希低 9 位都是 35（桶 35），
    // 在容量 16 / 32 / 64 / 128 / 256 下它们的桶号不同，成不了邻位。
    // 本文件**不**断言它们相邻 —— 桶内顺序取决于边表的行序，而那个行序是
    // 方言给的（见下面那条用例），不是一个可以写死的契约。
  })

  test('没被授权的角色回空数组（不是 null、不是 404）', async () => {
    const { service } = await open()
    expect(await service.listRoleMenuIds(SIGNED_IN, '1')).toEqual([])
  })

  test('孤儿授权照原样返回：边表投影，不 join system_menu', async () => {
    const { service } = await open()
    // `system_role` 3 有一行指向不存在的菜单 777777 —— 实测 JVM 回 `["777777"]`。
    // 这条与 `/system/role/get` 的 `menus` 数组相反（那条走 IN system_menu，
    // 孤儿行自然消失），两条读路径不能合并。
    expect(await service.listRoleMenuIds(SIGNED_IN, '3')).toEqual(['777777'])
  })

  test('角色不存在 → 1002002000 角色不存在', async () => {
    const { service } = await open()
    expect(await rejectionOf(service.listRoleMenuIds(SIGNED_IN, '999999'))).toEqual({
      kind: 'business:1002002000',
      message: '角色不存在',
    })
  })

  test('租户过滤：带 2001 头查 2002 的角色 → 角色不存在', async () => {
    const { service } = await open()
    const other: HttpContext = { ...SIGNED_IN, visitTenantId: '2001' }
    expect(await rejectionOf(service.listRoleMenuIds(other, '155'))).toEqual({
      kind: 'business:1002002000',
      message: '角色不存在',
    })
  })

  test('不带租户头能查到（visitTenantId=null 不过滤）', async () => {
    const { service } = await open()
    expect(await service.listRoleMenuIds(NO_TENANT, '155')).toEqual(ROLE_155_MENUS_JVM_ORDER)
  })
})

describe('list-user-roles', () => {
  test('用户 1 的两个角色按 HashSet 序（1 在 2 之前）', async () => {
    const { service } = await open()
    expect(await service.listUserRoleIds(SIGNED_IN, '1')).toEqual(['1', '2'])
  })

  test('零角色的用户回空数组', async () => {
    const { service } = await open()
    expect(await service.listUserRoleIds(SIGNED_IN, '7')).toEqual([])
  })

  test('用户不存在 → 100200**3**003（不是 2003）', async () => {
    const { service } = await open()
    expect(await rejectionOf(service.listUserRoleIds(SIGNED_IN, '999999'))).toEqual({
      kind: 'business:1002003003',
      message: '用户不存在',
    })
  })
})

describe('assign-role-menu', () => {
  test('全删全插：37 条换成 2 条，库里只剩那 2 条', async () => {
    const { db, service } = await open()
    expect(await service.assignRoleMenus(SIGNED_IN, { roleId: '155', menuIds: ['4032', '4033'] }))
      .toBe(true)
    expect((await roleMenuRowsOf(db.db, 155)).sort()).toEqual(['4032', '4033'])
  })

  test('写侧插入集合的顺序是 HashSet 序，不是提交序', async () => {
    const { service } = await open()
    // 这条验的是「交给 INSERT 的集合内容」，用读侧的 `listRoleMenuIds` 观察：
    // 3 个元素落在 3 个不同桶，所以读回来的顺序就是写进去的顺序。
    //
    // 提交 `65537,131073,1`（升序的另一种排列）→ `javaHashSetOrder` 给
    // `65537,1,131073`，与 JVM 的响应实测一致。
    await service.assignRoleMenus(SIGNED_IN, {
      roleId: '155',
      menuIds: ['65537', '131073', '1'],
    })
    expect(await service.listRoleMenuIds(SIGNED_IN, '155')).toEqual(['65537', '1', '131073'])
  })

  test('提交序不同但集合相同 → 读回同一个顺序（写侧已归一到 HashSet 序）', async () => {
    const { service } = await open()
    const orders = [
      ['1', '65537', '131073'],
      ['131073', '1', '65537'],
      ['65537', '131073', '1'],
    ]
    for (const menuIds of orders) {
      await service.assignRoleMenus(SIGNED_IN, { roleId: '155', menuIds })
      // 3 个编号两两不同桶，所以「桶号序」与「桶内插入序」在这里重合 ——
      // 这一条钉住的是「提交序被抹平了」，不是桶内顺序那条判据。
      expect(await service.listRoleMenuIds(SIGNED_IN, '155')).toEqual(['65537', '1', '131073'])
    }
  })

  test('menuIds 缺键 = 空集合 = 清空（最危险的一格，照抄 JVM）', async () => {
    const { db, service } = await open()
    // 实测 `{"roleId":155}` 把 37 条清成 0 条 —— DTO 里 `menuIds` 是
    // `NON_NULL + EMPTY_SET`，不是「没给就不动」。
    await service.assignRoleMenus(SIGNED_IN, { roleId: '155', menuIds: undefined })
    expect(await roleMenuRowsOf(db.db, 155)).toEqual([])
  })

  test('menuIds: [] 与缺键同结果，但走不同的解析分支', async () => {
    const { db, service } = await open()
    await service.assignRoleMenus(SIGNED_IN, { roleId: '155', menuIds: [] })
    expect(await roleMenuRowsOf(db.db, 155)).toEqual([])
  })

  test('重复 id 去重成一条（Set 语义，不撞主键）', async () => {
    const { db, service } = await open()
    // 与 `/system/role/create` 的 `menus` 相反：那条保留重复、故意撞主键（500）。
    await service.assignRoleMenus(SIGNED_IN, { roleId: '155', menuIds: ['4032', '4032'] })
    expect(await roleMenuRowsOf(db.db, 155)).toEqual(['4032'])
  })

  test('菜单不存在也照插 —— 边表不做任何外键校验', async () => {
    const { db, service } = await open()
    await service.assignRoleMenus(SIGNED_IN, { roleId: '155', menuIds: ['999999'] })
    expect(await roleMenuRowsOf(db.db, 155)).toEqual(['999999'])
    // 而读回来也照原样（同一条边表投影）。
    expect(await service.listRoleMenuIds(SIGNED_IN, '155')).toEqual(['999999'])
  })

  test('刷新主行 update_time，其余列一个都不动', async () => {
    const { db, service } = await open()
    expect(await roleUpdateTimeOf(db.db, 155)).toBe('2024-01-02 00:00:00')
    await service.assignRoleMenus(SIGNED_IN, { roleId: '155', menuIds: ['4032'] })
    expect(await roleUpdateTimeOf(db.db, 155)).not.toBe('2024-01-02 00:00:00')
    // `data_scope` / `data_scope_dept_ids` 保持原值（这条只碰边表 + update_time）。
    expect(await roleDataScopeOf(db.db, 155)).toEqual({ dataScope: 1, deptIds: '[]' })
  })

  test('roleId 缺键 / null → 1002002000 角色不存在', async () => {
    const { service } = await open()
    for (const roleId of [undefined, null] as const) {
      expect(await rejectionOf(service.assignRoleMenus(SIGNED_IN, { roleId, menuIds: [] }))).toEqual({
        kind: 'business:1002002000',
        message: '角色不存在',
      })
    }
  })

  test('角色不存在时一条边都不动', async () => {
    const { db, service } = await open()
    const before = await roleMenuRowsOf(db.db, 155)
    await rejectionOf(service.assignRoleMenus(SIGNED_IN, { roleId: '999999', menuIds: ['4032'] }))
    expect(await roleMenuRowsOf(db.db, 155)).toEqual(before)
  })

  test('跨租户的角色改不到（且报角色不存在，不是 403）', async () => {
    const { db, service } = await open()
    const other: HttpContext = { ...SIGNED_IN, visitTenantId: '2001' }
    expect(await rejectionOf(service.assignRoleMenus(other, { roleId: '155', menuIds: ['4032'] })))
      .toEqual({ kind: 'business:1002002000', message: '角色不存在' })
    expect((await roleMenuRowsOf(db.db, 155)).sort()).toEqual([...ROLE_155_MENUS_PHYS].sort())
  })
})

describe('assign-role-data-scope', () => {
  test('只写 data_scope 与 data_scope_dept_ids 两列', async () => {
    const { db, service } = await open()
    await service.assignRoleDataScope(SIGNED_IN, {
      roleId: '155',
      dataScope: 2,
      dataScopeDeptIds: ['100', '101'],
    })
    // 写入的是 `[100,101]`（无空格）；PG 的 `jsonb::text` 会渲染成 `[100, 101]`，
    // 那是**读**侧的表现，不是写进去的原文。断言写进去的原文。
    expect(await roleDataScopeOf(db.db, 155)).toEqual({ dataScope: 2, deptIds: '[100,101]' })
    // 边表一个字节都没动。
    expect((await roleMenuRowsOf(db.db, 155)).sort()).toEqual([...ROLE_155_MENUS_PHYS].sort())
  })

  test('落库是数字字面量、顺序走 HashSet 序（不是升序）', async () => {
    const { db, service } = await open()
    // 实测 `[70000,70001,70002,70003]` 落库 `[70001,70000,70003,70002]`。
    await service.assignRoleDataScope(SIGNED_IN, {
      roleId: '155',
      dataScope: 1,
      dataScopeDeptIds: ['70000', '70001', '70002', '70003'],
    })
    expect((await roleDataScopeOf(db.db, 155)).deptIds).toBe('[70001,70000,70003,70002]')
  })

  test('19 位编号不经过 double：原样落库', async () => {
    const { db, service } = await open()
    await service.assignRoleDataScope(SIGNED_IN, {
      roleId: '155',
      dataScope: 1,
      dataScopeDeptIds: ['9000000000020', '9000000000021'],
    })
    expect((await roleDataScopeOf(db.db, 155)).deptIds).toBe('[9000000000020,9000000000021]')
  })

  test('dataScopeDeptIds 缺键落 []，不是保持原值', async () => {
    const { db, service } = await open()
    await service.assignRoleDataScope(SIGNED_IN, {
      roleId: '155',
      dataScope: 1,
      dataScopeDeptIds: ['100', '101'],
    })
    expect((await roleDataScopeOf(db.db, 155)).deptIds).toBe('[100,101]')
    // DTO 里它是 `NON_NULL + EMPTY_SET`：缺键 → 空集合 → 写 []。
    await service.assignRoleDataScope(SIGNED_IN, {
      roleId: '155',
      dataScope: 1,
      dataScopeDeptIds: undefined,
    })
    expect((await roleDataScopeOf(db.db, 155)).deptIds).toBe('[]')
  })

  test('dataScope 没有取值域校验：0 与 99 都落库', async () => {
    const { db, service } = await open()
    // 契约里的 1..5 是**前端**的选项范围，服务端不校验（实测两次都是 200 true）。
    for (const dataScope of [0, 99]) {
      await service.assignRoleDataScope(SIGNED_IN, {
        roleId: '155', dataScope, dataScopeDeptIds: [],
      })
      expect((await roleDataScopeOf(db.db, 155)).dataScope).toBe(dataScope)
    }
  })

  test('次序：角色存在性先于 dataScope 判空', async () => {
    const { service } = await open()
    // 实测 `{"roleId":999999}` → `角色不存在`（不是 `数据范围不能为空`）。
    expect(await rejectionOf(service.assignRoleDataScope(SIGNED_IN, {
      roleId: '999999', dataScope: null, dataScopeDeptIds: [],
    }))).toEqual({ kind: 'business:1002002000', message: '角色不存在' })
    // 角色存在而 dataScope 缺键 → 400。
    expect(await rejectionOf(service.assignRoleDataScope(SIGNED_IN, {
      roleId: '155', dataScope: null, dataScopeDeptIds: [],
    }))).toEqual({ kind: 'validation', message: '数据范围不能为空' })
  })
})

describe('assign-user-role', () => {
  test('全删全插 + 刷新 update_time', async () => {
    const { db, service } = await open()
    expect(await userUpdateTimeOf(db.db, 5)).toBe('2024-01-02 00:00:00')
    await service.assignUserRoles(SIGNED_IN, { userId: '5', roleIds: ['1', '2'] })
    expect((await userRoleRowsOf(db.db, 5)).sort()).toEqual(['1', '2'])
    expect(await userUpdateTimeOf(db.db, 5)).not.toBe('2024-01-02 00:00:00')
  })

  test('roleIds 缺键 = 清空该用户的全部角色', async () => {
    const { db, service } = await open()
    await service.assignUserRoles(SIGNED_IN, { userId: '5', roleIds: undefined })
    expect(await userRoleRowsOf(db.db, 5)).toEqual([])
  })

  test('roleIds 有可见性校验：999999 不存在 → 1002002000 角色不存在', async () => {
    const { db, service } = await open()
    // 与 `assign-role-menu` 的 `menuIds` **不对称**：那条一个校验都没有。
    expect(await rejectionOf(service.assignUserRoles(SIGNED_IN, {
      userId: '1', roleIds: ['999999'],
    }))).toEqual({ kind: 'business:1002002000', message: '角色不存在' })
    // 失败时一行都不动。
    expect((await userRoleRowsOf(db.db, 1)).sort()).toEqual(['1', '2'])
  })

  test('roleIds 里混一个不存在的也整体拒绝（集合相等判据）', async () => {
    const { service } = await open()
    expect(await rejectionOf(service.assignUserRoles(SIGNED_IN, {
      userId: '1', roleIds: ['1', '999999'],
    }))).toEqual({ kind: 'business:1002002000', message: '角色不存在' })
  })

  test('userId 缺键 → 1002003003 用户不存在', async () => {
    const { service } = await open()
    expect(await rejectionOf(service.assignUserRoles(SIGNED_IN, {
      userId: undefined, roleIds: [],
    }))).toEqual({ kind: 'business:1002003003', message: '用户不存在' })
  })

  test('空 roleIds 跳过可见性校验（不会去查一次空 IN）', async () => {
    const { db, service } = await open()
    expect(await service.assignUserRoles(SIGNED_IN, { userId: '1', roleIds: [] })).toBe(true)
    expect(await userRoleRowsOf(db.db, 1)).toEqual([])
  })

  test('跨租户的角色不可见 → 角色不存在', async () => {
    const { db, service } = await open()
    // 造一个 2001 租户的角色，然后以 2002 身份授权它。
    await db.db.connection().query(
      "INSERT INTO system_role (create_time, id, code, tenant_id, status, type, data_scope)"
        + " VALUES ('2024-01-01 00:00:00', 900, 'other-tenant', 2001, 1, 2, 1)",
    )
    expect(await rejectionOf(service.assignUserRoles(SIGNED_IN, {
      userId: '1', roleIds: ['900'],
    }))).toEqual({ kind: 'business:1002002000', message: '角色不存在' })
    // 不带租户头就能授（`visitTenantId: null` 不过滤）——这是 Kotlin 的 `?.let`。
    expect(await service.assignUserRoles(NO_TENANT, { userId: '1', roleIds: ['900'] })).toBe(true)
    expect(await userRoleRowsOf(db.db, 1)).toEqual(['900'])
  })
})

describe('请求体解析（Jackson 那一层）', () => {
  test('menuIds: null 是 400，不是「清空」', async () => {
    // `Set` 不是 `Set?`：Jackson 收不了 null。缺键才是「清空」。
    expect(() => parseRoleMenuCommand({ roleId: 155, menuIds: null }))
      .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('menuIds 元素 null / 空串 / "null" / 全空白 都是 400', async () => {
    for (const element of [null, '', 'null', '  ']) {
      expect(() => parseRoleMenuCommand({ roleId: 155, menuIds: [element] }))
        .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
    }
  })

  test('menuIds 元素：数字截断、字符串 trim、布尔/对象/数组 400', async () => {
    expect(parseRoleMenuCommand({ roleId: 155, menuIds: [4032.9] }).menuIds).toEqual(['4032'])
    expect(parseRoleMenuCommand({ roleId: 155, menuIds: [' 4032 '] }).menuIds).toEqual(['4032'])
    expect(parseRoleMenuCommand({ roleId: 155, menuIds: ['+4032'] }).menuIds).toEqual(['4032'])
    for (const element of [true, {}, [4032]]) {
      expect(() => parseRoleMenuCommand({ roleId: 155, menuIds: [element] }))
        .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
    }
  })

  test('menuIds 整体给标量/对象是 400', async () => {
    for (const value of ['4032', 4032, {}, true]) {
      expect(() => parseRoleMenuCommand({ roleId: 155, menuIds: value }))
        .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
    }
  })

  test('roleId：字符串可接受（含前导 +、前后空白），"" / "null" 读成 null', async () => {
    // 实测 `{"roleId":"155",…}` 与 `{"roleId":" 155 "}` 都成功。
    expect(parseRoleMenuCommand({ roleId: '155' }).roleId).toBe('155')
    expect(parseRoleMenuCommand({ roleId: ' +155 ' }).roleId).toBe('155')
    expect(parseRoleMenuCommand({ roleId: 1.9 }).roleId).toBe('1')
    // `Long?` 的 null 字面量识别：`""` / `"null"` / 全空白都读成 null，
    // 于是服务层回 `角色不存在`（实测就是这个结果）。
    for (const value of ['', 'null', '  ']) {
      expect(parseRoleMenuCommand({ roleId: value }).roleId).toBeNull()
    }
  })

  test('roleId 布尔/对象/超出 64 位都是 400', async () => {
    for (const value of [true, {}, 'abc', '9223372036854775808']) {
      expect(() => parseRoleMenuCommand({ roleId: value }))
        .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
    }
  })

  test('未知键被忽略（Jackson 的默认行为）', async () => {
    expect(parseRoleMenuCommand({ roleId: 155, menuIds: [4032], zzz: 1 }).roleId).toBe('155')
  })

  test('dataScope：数字截断、字符串可接受、"" / "null" 读成 null', async () => {
    expect(parseRoleDataScopeCommand({ dataScope: 2.7 }).dataScope).toBe(2)
    expect(parseRoleDataScopeCommand({ dataScope: '2' }).dataScope).toBe(2)
    expect(parseRoleDataScopeCommand({ dataScope: '' }).dataScope).toBeNull()
    expect(parseRoleDataScopeCommand({ dataScope: 'null' }).dataScope).toBeNull()
    // 越 int32 是 400（Kotlin 的 `Int`）。
    expect(() => parseRoleDataScopeCommand({ dataScope: 2147483648 }))
      .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(() => parseRoleDataScopeCommand({ dataScope: true }))
      .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('roleIds 与 menuIds 同一份判据（成功路径）', async () => {
    expect(parseUserRoleCommand({ userId: 5, roleIds: ['3'] }).roleIds).toEqual(['3'])
    expect(parseUserRoleCommand({ userId: 5 }).roleIds).toBeUndefined()
  })

  test('roleIds: null 是 400', async () => {
    expect(() => parseUserRoleCommand({ userId: 5, roleIds: null }))
      .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
    expect(() => parseRoleDataScopeCommand({ roleId: 155, dataScope: 1, dataScopeDeptIds: null }))
      .toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('dataScopeDeptIds 元素 null 是 400（这一列读侧允许 null，写侧不允许）', async () => {
    expect(() => parseRoleDataScopeCommand({
      roleId: 155, dataScope: 1, dataScopeDeptIds: [null],
    })).toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })
})

describe('路由层的协议判据', () => {
  test('两条 GET：roleId / userId 走查询参数', async () => {
    const { app } = await open()
    expect(await call(app, '/system/permission/list-role-menus', { query: 'roleId=155' }))
      .toEqual(ROLE_155_MENUS_JVM_ORDER)
    expect(await call(app, '/system/permission/list-user-roles', { query: 'userId=1' }))
      .toEqual(['1', '2'])
  })

  test('缺参数 → 请求参数 X 不能为空', async () => {
    const { app } = await open()
    expect(await rejectionOf(call(app, '/system/permission/list-role-menus')))
      .toEqual({ kind: 'validation', message: '请求参数 roleId 不能为空' })
    expect(await rejectionOf(call(app, '/system/permission/list-user-roles')))
      .toEqual({ kind: 'validation', message: '请求参数 userId 不能为空' })
  })

  test('?roleId=（空串）→ 格式错误，不是「不能为空」', async () => {
    const { app } = await open()
    expect(await rejectionOf(call(app, '/system/permission/list-role-menus', { query: 'roleId=' })))
      .toEqual({ kind: 'validation', message: '请求参数 roleId 格式错误' })
  })

  test('重复键 → 格式错误（Ktor 的委托语义，不是「取第一个」）', async () => {
    const { app } = await open()
    // 与 CRUD 条件参数（`legacyFirstParameter`，重复取第一个且不报错）是两条路径。
    expect(await rejectionOf(call(app, '/system/permission/list-role-menus', {
      query: 'roleId=1&roleId=155',
    }))).toEqual({ kind: 'validation', message: '请求参数 roleId 格式错误' })
  })

  test('?roleId=abc 与 1.0 都是格式错误', async () => {
    const { app } = await open()
    for (const value of ['abc', '1.0', '%2016%20']) {
      expect(await rejectionOf(call(app, '/system/permission/list-role-menus', {
        query: `roleId=${value}`,
      }))).toEqual({ kind: 'validation', message: '请求参数 roleId 格式错误' })
    }
  })

  test('POST 要 application/json：text/plain + 合法 JSON 也是 400', async () => {
    const { app } = await open()
    expect(await rejectionOf(call(app, '/system/permission/assign-role-menu', {
      method: 'POST',
      raw: '{"roleId":155,"menuIds":[]}',
      contentType: 'text/plain',
    }))).toEqual({
      kind: 'validation',
      message: '请求体缺失、格式错误或 Content-Type 不受支持',
    })
  })

  test('POST 空体 / 坏 JSON / 数组 / 字面量 null 都是 400', async () => {
    const { app } = await open()
    for (const raw of ['', '   ', '{bad', '[1,2]', 'null', '123', '"str"']) {
      expect(await rejectionOf(call(app, '/system/permission/assign-role-menu', {
        method: 'POST',
        raw,
      }))).toEqual({
        kind: 'validation',
        message: '请求体缺失、格式错误或 Content-Type 不受支持',
      })
    }
  })

  test('不带 Content-Type 也是 400（与 receiveText 那条通道相反）', async () => {
    const { app } = await open()
    expect(await rejectionOf(call(app, '/system/permission/assign-role-menu', {
      method: 'POST',
      raw: '{"roleId":155,"menuIds":[]}',
      contentType: null,
    }))).toEqual({
      kind: 'validation',
      message: '请求体缺失、格式错误或 Content-Type 不受支持',
    })
  })

  test('匿名先 401，不会先报请求体错误', async () => {
    const { app } = await open()
    // 反过来就能用错误文案探出「这个端点读不读请求体」，也就探出了它存在。
    const anonymous: HttpContext = { principal: null, visitTenantId: '2002', accessToken: null }
    const error = await rejectionOf(call(app, '/system/permission/assign-role-menu', {
      method: 'POST',
      raw: '{bad',
      context: anonymous,
    }))
    expect(error.kind).toBe('authentication')
  })

  test('三条 POST 的正常路径返回 true', async () => {
    const { app } = await open()
    expect(await call(app, '/system/permission/assign-role-menu', {
      method: 'POST', raw: '{"roleId":155,"menuIds":[4032]}',
    })).toBe(true)
    expect(await call(app, '/system/permission/assign-role-data-scope', {
      method: 'POST', raw: '{"roleId":155,"dataScope":1,"dataScopeDeptIds":[]}',
    })).toBe(true)
    expect(await call(app, '/system/permission/assign-user-role', {
      method: 'POST', raw: '{"userId":5,"roleIds":[3]}',
    })).toBe(true)
  })

  test('未注册的路径回 NOT_HANDLED（不被相邻模块吃掉）', async () => {
    const { app } = await open()
    expect(await call(app, '/system/permission/unknown')).toBe(NOT_HANDLED)
    expect(await call(app, '/system/role/get', { query: 'id=1' })).toBe(NOT_HANDLED)
  })
})
