import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { query, type DatabaseHandle } from './support/grm.ts'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  DatabaseMenuCatalogLock,
  MenuCatalogService,
  stableMenuId,
  type MenuCatalog,
} from '../backend/index.ts'
import { button, catalogOf, declaration, directory } from './support/declarations.ts'
import {
  countMenus,
  insertMenu,
  openSqlite,
  readMenu,
  readMetadata,
  readMetadataValues,
  readRoleMappings,
} from './support/database.ts'

/**
 * 逐条对照 Kotlin `MenuCatalogPersistenceTest` 的六个场景（真 sql.js 库）。
 *
 * 与 Kotlin 的两点差异都写在涉及的那条用例里：
 * 1. Kotlin 用 Jimmer 的 `client.save()` 模拟「管理员在后台改了一行」；TS 侧没有 ORM，
 *    直接 `UPDATE system_menu` 写同样的列。效果等价，因为被测代码读的就是这些列。
 * 2. `MenuOverrides.record()`（把后台表单提交转成人工覆盖）属于 `CrudMutationSpi`，
 *    不在本服务里；对应用例只覆盖「同步不会吃掉覆盖」的一半，另一半记在台账的
 *    「未迁移」项里，不假装测过。
 */

const opened: DatabaseHandle[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/** 开一套真库 + 真 service。 */
async function harness(): Promise<{
  readonly db: Db
  readonly service: MenuCatalogService
}> {
  const handle = await openSqlite()
  opened.push(handle)
  const db = handle.db
  return { db, service: new MenuCatalogService(db, new DatabaseMenuCatalogLock(db)) }
}

/** 后台管理员改了某行（等价 Kotlin 的 `client.save(SystemMenu { … })`）。 */
async function editMenu(
  db: Db,
  id: number,
  changes: { readonly name?: string; readonly visible?: boolean; readonly path?: string },
): Promise<void> {
  if (changes.name !== undefined) {
    await query(db, 'UPDATE system_menu SET name = ? WHERE id = ?', [changes.name, id])
  }
  if (changes.visible !== undefined) {
    await query(db, 'UPDATE system_menu SET visible = ? WHERE id = ?', [Number(changes.visible), id])
  }
  if (changes.path !== undefined) {
    await query(db, 'UPDATE system_menu SET path = ? WHERE id = ?', [changes.path, id])
  }
}

/** 平台校验错误断言：断言 `kind` 与文案，不看异常类名。 */
function expectValidationError(error: unknown, message: string): void {
  expect(isPlatformError(error)).toBe(true)
  expect((error as Error).message).toBe(message)
}

describe('菜单目录物化', () => {
  test('物化菜单保留旧 ID 与授权，覆盖在重同步、移除、重装后仍生效', async () => {
    const { db, service } = await harness()
    // 种子里已有一条同构菜单（`/items` + `items/index`），同步必须认领它而不是新插一行。
    await insertMenu(db, { id: 17, name: '现有名称', sort: 7, path: '/items', component: 'items/index' })
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [3, 17])

    const manifest = catalogOf([declaration()])
    expect(await service.synchronize(manifest)).toBe(1)

    // 首次同步认领了 17 号行并把源码默认值写进去，名称仍是库里原来的「现有名称」
    // （没有元数据行时，与默认值不同的库值一律先当人工覆盖）。
    expect((await readMenu(db, 17))?.name).toBe('现有名称')

    // 第二次同步不该动这一行：`unchanged` 判定通过时连 `update_time` 都不刷新。
    // 用一个明显早于当前时间的哨兵值钉住它 —— 判据是「没被重写」，
    // 而不是「两次 within 同一秒的 nowText() 相等」。
    await query(db, 'UPDATE system_menu SET update_time = ? WHERE id = ?', ['2020-01-01 00:00:00', 17])
    expect(await service.synchronize(manifest)).toBe(1)
    expect((await readMenu(db, 17))?.updateTime).toBe('2020-01-01 00:00:00')

    expect(await service.hasDefaults(17)).toBe(true)

    // 管理员改名并隐藏。
    await editMenu(db, 17, { name: '人工覆盖', visible: false })
    // 源码升级：名称与图标都变，但人工改过的名称/显隐必须留住，图标跟着源码走。
    await service.synchronize(catalogOf([declaration({ name: '新默认', icon: 'new' })]))
    const saved = await readMenu(db, 17)
    expect(saved?.name).toBe('人工覆盖')
    expect(saved?.visible).toBe(false)

    // 包被卸载：菜单行变成详情页（`visible = false`，不进侧栏），但元数据保留
    // （否则重装会丢掉全部覆盖）。
    expect(await service.synchronize(catalogOf([], []))).toBe(0)
    expect((await readMenu(db, 17))?.visible).toBe(false)
    // 重装：**仍**是详情页 —— 管理员那句「隐藏」是一条人工覆盖，跨卸载/重装保留。
    //
    // 这条判据在 `status` 列还在时是反的：那时人工只改 `visible`，`status` 由同步
    // 写回 `1`，于是「重装后重新可见」。`system_menu.status` 删除后 `visible` 既是
    // 启用位又是可覆盖字段，两者合一 —— 「人工隐藏」与「包被卸载」在库里长得一样
    // （都是 `visible = false`），但一个进 `overrides`、一个不进，重装时才有区别。
    await service.synchronize(manifest)
    expect((await readMenu(db, 17))?.visible).toBe(false)
    expect((await readMenu(db, 17))?.name).toBe('人工覆盖')

    // 重置：回到源码默认值 —— 名称与显隐一起回来。
    expect(await service.reset(17)).toBe(true)
    expect((await readMenu(db, 17))?.name).toBe('设备')
    expect((await readMenu(db, 17))?.visible).toBe(true)
    // 没有元数据行的菜单无从重置。
    expect(await service.reset(99)).toBe(false)

    // 换包（只改 metaId 前缀，component/path 不动）：必须接管原元数据行，
    // 不能按新 identity 再插一行 —— `system_menu_metadata.menu_id` 上有唯一约束，
    // 那会撞唯一键、整批同步回滚并 500。
    const renamed = declaration({
      name: '设备', icon: 'new',
      metaId: '@example/items-v2:items', packageName: '@example/items-v2',
    })
    expect(await service.synchronize(
      catalogOf([renamed], ['@example/items-v2']),
    )).toBe(1)
    expect((await readMenu(db, 17))?.name).toBe('设备')
    expect(await readMetadata(db)).toEqual([
      { id: 'host:@example/items-v2:items', menuId: 17, active: true },
    ])
    expect(await service.hasDefaults(17)).toBe(true)

    // 换回原包：同样接管回来。
    expect(await service.synchronize(manifest)).toBe(1)
    expect(await readMetadata(db)).toEqual([
      { id: 'host:@example/items:items', menuId: 17, active: true },
    ])

    // 角色授权始终指向原 menu_id（换包不新增行）。
    expect(await readRoleMappings(db)).toEqual([{ roleId: 3, menuId: 17 }])
    expect(await countMenus(db)).toBe(1)

    // 新增页面：用稳定编号插一行。
    const fresh = declaration({ metaId: '@example/items:new', component: 'new/index', path: '/new' })
    const expanded = catalogOf([declaration(), fresh])
    await service.synchronize(expanded)
    const freshId = stableMenuId('host:@example/items:new')
    expect((await readMenu(db, freshId))?.name).toBe('设备')

    // 有人把这条菜单删了：下一次同步把元数据标成 inactive 并写回一行停用的菜单。
    await query(db, 'DELETE FROM system_menu WHERE id = ?', [freshId])
    await service.synchronize(expanded)
    expect((await readMenu(db, freshId))?.visible).toBe(false)
    // 重置：元数据仍是 active（声明还在，只是这一行被删了），所以回到默认值并重新启用。
    // inactive 的元数据才会「回到默认值但保持停用」，那条分支在下一段覆盖。
    expect(await service.reset(freshId)).toBe(true)
    expect((await readMenu(db, freshId))?.visible).toBe(true)
    expect((await readMenu(db, freshId))?.name).toBe('设备')
  })

  test('已有元数据时同构旧菜单合并授权后删除', async () => {
    const { db, service } = await harness()
    const manifest = catalogOf([declaration()])
    await service.synchronize(manifest)
    const keeperId = stableMenuId('host:@example/items:items')
    expect((await readMenu(db, keeperId))?.visible).toBe(true)

    // 种子或外部写入在声明行之外又插了一行同构菜单（同 component、同 path、同父级），
    // 并带着角色授权。不合并的话它会永久留在侧栏。
    await insertMenu(db, { id: 17, name: '设备', path: '/items', component: 'items/index' })
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [3, 17])
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [4, 17])

    expect(await service.synchronize(manifest)).toBe(1)
    // 重复行已被删除，授权并到保留行上。
    expect(await readMenu(db, 17)).toBeNull()
    expect(await readRoleMappings(db)).toEqual([
      { roleId: 3, menuId: keeperId },
      { roleId: 4, menuId: keeperId },
    ])
    // 元数据只有一行（重复行的清理不该顺手多建一份元数据）。
    expect(await readMetadata(db)).toHaveLength(1)
  })

  test('页面换包后旧种子行按「同地址」清理：否则同一路径两份菜单会让路由两边都停用', async () => {
    const { db, service } = await harness()
    // 实测场景（2026-11-22，本机空库跑完 90 条 SQLite 迁移）：首页页面的 component
    // 从种子里的 `home/index` 换成了 `scada/home/index`（页面搬进 scada-runtime 包），
    // path 仍是 `/home`。旧判据要求 component 相同才算重复，于是种子行既没被认领、
    // 也没被清理，与声明行一起留在侧栏；而 `ui/src/host/routing/index.ts` 发现同址会把**两边都停用**，
    // 用户看到的是「首页打不开」，不是「多了一条菜单」。
    await insertMenu(db, { id: 9000000000005, name: '首页', path: '/home', component: 'home/index' })
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [3, 9000000000005])

    const manifest = catalogOf([
      declaration({ metaId: '@example/items:home', component: 'scada/home/index', path: '/home', name: '首页' }),
    ], ['@example/items'])
    await service.synchronize(manifest)
    const keeperId = stableMenuId('host:@example/items:home')

    // 旧行被清理（不是只停用），授权并到保留行上：否则同一地址会有两份，路由两边都不挂。
    expect(await readMenu(db, 9000000000005)).toBeNull()
    expect((await readMenu(db, keeperId))?.component).toBe('scada/home/index')
    expect(await readRoleMappings(db)).toEqual([{ roleId: 3, menuId: keeperId }])
    // 同址页面只剩一行，这是「路由能挂上」的充要条件。
    expect(
      await countMenus(db, "type = 2 AND trim(path, '/') = 'home'"),
    ).toBe(1)
  })

  test('有子菜单的重复行不动：只删授权不删菜单会留下点不开的空壳', async () => {
    const { db, service } = await harness()
    const manifest = catalogOf([declaration()])
    await service.synchronize(manifest)
    const keeperId = stableMenuId('host:@example/items:items')

    await insertMenu(db, { id: 17, name: '设备', path: '/items', component: 'items/index' })
    // 重复行自己有孩子：连子树一起删是用户没要求的破坏，保留更安全。
    await insertMenu(db, { id: 18, name: '子页面', parentId: 17, path: 'child', component: 'items/child' })

    await service.synchronize(manifest)
    expect((await readMenu(db, 17))?.name).toBe('设备')
    expect((await readMenu(db, 18))?.name).toBe('子页面')
    expect((await readMenu(db, keeperId))?.visible).toBe(true)
  })

  test('页面改挂到新目录后旧目录不停留成空壳', async () => {
    const { db, service } = await harness()
    const fault = directory('directory:/Fault', '故障管理', '/Fault', null)
    const page = declaration({
      metaId: '@example/items:Fault-faultList',
      name: '故障上报记录',
      component: 'Fault/faultList/index',
      path: 'faultList',
      parentMetaId: fault.metaId,
    })
    expect(await service.synchronize(catalogOf([fault, page]))).toBe(2)
    const faultId = stableMenuId('host:directory:/Fault')
    const pageId = stableMenuId('host:@example/items:Fault-faultList')
    expect((await readMenu(db, faultId))?.visible).toBe(true)
    expect((await readMenu(db, pageId))?.parentId).toBe(faultId)

    // 故障记录并入维修管理，/Fault 目录不再声明。
    // 旧实现读同步前的快照，页面的旧 parent_id 还在，会把 /Fault 判成「还有孩子」并保活，
    // 结果侧栏留下一个点进去什么都没有的空壳。
    const repair = directory('directory:/Repair', '维修管理', '/Repair', null)
    const moved = { ...page, parentMetaId: repair.metaId }
    expect(await service.synchronize(catalogOf([repair, moved]))).toBe(2)
    const repairId = stableMenuId('host:directory:/Repair')
    expect((await readMenu(db, repairId))?.visible).toBe(true)
    expect((await readMenu(db, pageId))?.parentId).toBe(repairId)
    expect((await readMenu(db, faultId))?.visible).toBe(false)
    expect((await readMenu(db, faultId))?.visible).toBe(false)
  })

  test('嵌套目录从里到外逐层保活', async () => {
    const { db, service } = await harness()
    const outer = directory('directory:/outer', '运维中心', '/outer', null)
    const inner = directory('directory:/outer/inner', '巡检管理', 'inner', outer.metaId)
    expect(await service.synchronize(catalogOf([outer, inner]))).toBe(2)
    const outerId = stableMenuId('host:directory:/outer')
    const innerId = stableMenuId('host:directory:/outer/inner')

    // 过渡期：库里有一条不归任何包管的旧页面挂在内层目录下（Flyway 种子 / 外部写入）。
    await insertMenu(db, { id: 18, name: '旧页面', parentId: innerId, path: 'legacy', component: 'legacy/index' })

    // 两层目录同时退出声明：内层靠那条未声明的旧页面保活，外层只能靠「内层被保活」保活。
    // 只遍历一轮、并且只看原始状态时，外层会先被判成没人用而隐藏（`visible = false`），
    // 把内层一起挂空。
    expect(await service.synchronize(catalogOf([], []))).toBe(0)
    expect((await readMenu(db, innerId))?.visible).toBe(true)
    expect((await readMenu(db, outerId))?.visible).toBe(true)
    expect((await readMenu(db, 18))?.visible).toBe(true)
  })

  test('早先版本留下的可见空壳目录会被同步治愈', async () => {
    const { db, service } = await harness()
    const fault = directory('directory:/Fault', '故障管理', '/Fault', null)
    const page = declaration({
      metaId: '@example/items:Fault-faultList',
      name: '故障上报记录',
      component: 'Fault/faultList/index',
      path: 'faultList',
      parentMetaId: fault.metaId,
    })
    await service.synchronize(catalogOf([fault, page]))
    const faultId = stableMenuId('host:directory:/Fault')

    // 模拟「旧版本同步过一次」的结果：元数据已是 inactive，但菜单行还亮着、也没有孩子。
    // 不治的话这个空壳会一直留在侧栏（inactive 的元数据根本进不了 active 分支）。
    await query(db, 'UPDATE system_menu SET visible = ? WHERE id = ?', [1, faultId])
    await query(db, 'UPDATE system_menu_metadata SET active = ? WHERE id = ?', [0, `host:${fault.metaId}`])
    expect((await readMenu(db, faultId))?.visible).toBe(true)

    // 再同步：声明里去掉了 /Fault（页面挂到维修管理下），必须顺手把空壳停掉。
    const repair = directory('directory:/Repair', '维修管理', '/Repair', null)
    await service.synchronize(catalogOf([repair, { ...page, parentMetaId: repair.metaId }]))
    expect((await readMenu(db, faultId))?.visible).toBe(false)
    expect((await readMenu(db, faultId))?.visible).toBe(false)
  })

  test('只换包名时两个页面各自的同名按钮不会互相抢行', async () => {
    const { db, service } = await harness()
    const items = declaration()
    const orders = declaration({
      metaId: '@example/items:orders', name: '订单', component: 'orders/index', path: '/orders',
    })
    // 两个页面各有一个「重置」，都没有权限码：早期菜单全站 108/247 个按钮都是这种写法。
    //
    // `packageName` 必须跟着页面一起换：`ownKeyOfDeclaration` 靠「去掉包名前缀」得到
    // 与包名无关的页内身份，换包时若还留着旧包名，前缀剥不下来、身份就对不上了。
    const resetOf = (page: { readonly metaId: string; readonly packageName: string }) => button(
      `${page.packageName}:${page.metaId.slice(page.metaId.indexOf(':') + 1)}#btn-zhong-zhi`,
      '重置',
      page.metaId,
      '',
      page.packageName,
    )
    const first = catalogOf([items, orders, resetOf(items), resetOf(orders)])
    expect(await service.synchronize(first)).toBe(4)
    const itemsId = stableMenuId(`host:${items.metaId}`)
    const ordersId = stableMenuId(`host:${orders.metaId}`)
    const itemsResetId = stableMenuId(`host:${resetOf(items).metaId}`)
    const ordersResetId = stableMenuId(`host:${resetOf(orders).metaId}`)

    // 管理员在「订单」页给「重置」授了权，换包之后它必须还在原 menu_id 上。
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [7, ordersResetId])

    // 拆包：两个页面一起换到新包（只改包名与前缀，包内 component 与按钮文案都不动）。
    // 旧实现按「文案 + 权限码」在全站认领按钮，`重置|""` 一次命中两行，整批同步 400。
    const renamed = '@example/items-v2'
    const movedItems = { ...items, metaId: `${renamed}:items`, packageName: renamed }
    const movedOrders = { ...orders, metaId: `${renamed}:orders`, packageName: renamed }
    const moved = catalogOf(
      [movedItems, movedOrders, resetOf(movedItems), resetOf(movedOrders)],
      [renamed],
    )
    expect(await service.synchronize(moved)).toBe(4)

    // 页面按 component 接管，按钮按页内身份接管：menu_id 一个都不许换。
    expect((await readMenu(db, itemsId))?.name).toBe('设备')
    expect((await readMenu(db, ordersId))?.name).toBe('订单')
    expect((await readMenu(db, itemsResetId))?.parentId).toBe(itemsId)
    expect((await readMenu(db, ordersResetId))?.parentId).toBe(ordersId)
    expect((await readMenu(db, itemsResetId))?.visible).toBe(true)
    // 换包不新增行、不停用旧行，角色授权继续指向原 menu_id。
    expect(await countMenus(db)).toBe(4)
    expect(await readRoleMappings(db)).toEqual([{ roleId: 7, menuId: ordersResetId }])
    expect((await readMetadata(db)).filter((row) => row.active)).toHaveLength(4)
  })

  test('多条兄弟路由共用同一个参数化组件时，页面声明不该被判成「多个旧菜单」', async () => {
    const { db, service } = await harness()
    const scada = directory('directory:/scada', '组态', '/scada', null)
    // 实测形态（`V20261222__system_page_canvas_menu.sql`）：十条「（画布）」菜单
    // 共用 `scada/published/index`，各自用**路由末段**当画面 code。它们不是同一页面，
    // 而是同一个参数化组件的十个地址。旧判据只比 component，`legacy.length` 直接是 10，
    // 整批同步 400，登录后拉权限/菜单永远失败（前端停在骨架屏）。
    await insertMenu(db, { id: 9000000000031, name: '岗位管理（画布）', parentId: 9000000000020, path: '/scada/post-page', component: 'scada/published/index' })
    await insertMenu(db, { id: 9000000000032, name: '角色管理（画布）', parentId: 9000000000020, path: '/scada/role-page', component: 'scada/published/index' })
    await insertMenu(db, { id: 9000000000020, name: '组态', type: 1, path: '/scada', component: '' })

    const published = declaration({
      metaId: '@example/items:scada-published',
      name: '已发布页面',
      component: 'scada/published/index',
      path: 'published',
      parentMetaId: 'directory:/scada',
      visible: false,
    })
    // 不抛 400，且**一个旧画布行都不许被认领/删除**：它们是别的页面。
    expect(await service.synchronize(catalogOf([scada, published]))).toBe(2)
    for (const id of [9000000000031, 9000000000032]) {
      expect(await readMenu(db, id)).not.toBeNull()
    }
    // 声明得到自己的一行（按页内身份兜底，或按新编号插入），不与兄弟路由共用 menu_id。
    const declared = stableMenuId('host:@example/items:scada-published')
    expect((await readMenu(db, declared))?.component).toBe('scada/published/index')
  })

  test('认领的旧行会迁到声明的父级：旧父级是历史位置，不是人工覆盖', async () => {
    const { db, service } = await harness()
    const outer = directory('directory:/outer', '外部', '/outer', null)
    expect(await service.synchronize(catalogOf([outer]))).toBe(1)
    const outerId = stableMenuId('host:directory:/outer')
    // 种子/外部写入：页面挂在 `/outer` 下，没有任何元数据行（管理员没动过它）。
    // 这是「认领」的另一半隐患：库里那行与源码默认值不同的**所有**字段都会被
    // `decideOverrides` 当成人工覆盖，`parentId` 也不例外 —— 于是声明里算出来的
    // 父级永远写不进去，页面停在旧目录下；旧目录一被清理就成了孤儿。
    await insertMenu(db, {
      id: 17, name: '设备', parentId: outerId, path: 'items', component: 'items/index',
    })

    // 源码把它改挂到根级（地址仍是 `/outer/items` 的那个页面本身不搬家也会认回，
    // 这里换成根级声明 + 相对路径 `outer/items` 保持同一完整地址）。
    expect(await service.synchronize(catalogOf([
      declaration({ metaId: '@example/items:items', parentMetaId: null, path: '/outer/items' }),
    ]))).toBe(1)
    // 根级在库里是 `NULL`（`parentId ?? 0` 在读取侧归一，落库侧保留 null）。
    expect((await readMenu(db, 17))?.parentId).toBeNull()
  })

  test('种子目录在任意层级都按完整 URL 认领；页面绝对路由仍挂在目录下', async () => {
    const { db, service } = await harness()
    // 平台种子：物联网 5000 在根级，告警中心 5028 是它的子目录，告警记录 5029 在 5028 下。
    // 三行都没有元数据行，模拟「全新库首次登录同步」。
    await insertMenu(db, { id: 5000, name: '物联网', type: 1, path: '/iot', component: '' })
    await insertMenu(db, {
      id: 5028, name: '告警中心', type: 1, parentId: 5000, path: '/iot/alert-center', component: '',
    })
    await insertMenu(db, {
      id: 5029, name: '告警记录', type: 2, parentId: 5028,
      path: '/iot/alert/record', component: 'iot/alert/record/index',
    })

    const iot = directory('directory:/iot', '物联网', '/iot', null)
    const alert = directory('directory:/iot/alert-center', '告警中心', 'alert-center', iot.metaId)
    const record = declaration({
      metaId: '@example/items:iot-alert-record',
      name: '告警记录',
      component: 'iot/alert/record/index',
      path: '/iot/alert/record',
      parentMetaId: alert.metaId,
    })

    expect(await service.synchronize(catalogOf([iot, alert, record]))).toBe(3)
    // 不能因为旧行不在根级就新建一条目录：行数仍是种子那三行，编号与父子关系都沿用。
    expect(await countMenus(db)).toBe(3)
    expect((await readMenu(db, 5028))?.parentId).toBe(5000)
    expect((await readMenu(db, 5028))?.name).toBe('告警中心')
    expect((await readMenu(db, 5029))?.parentId).toBe(5028)
    expect((await readMenu(db, 5029))?.path).toBe('/iot/alert/record')

    // 第二轮同步必须幂等：不新建目录、不改父级。
    expect(await service.synchronize(catalogOf([iot, alert, record]))).toBe(3)
    expect(await countMenus(db)).toBe(3)
    expect((await readMenu(db, 5028))?.parentId).toBe(5000)
  })

  test('旧「菜单目录」组行（空组件）占着声明地址时被接管清理，而不是留下两条同址路由', async () => {
    const { db, service } = await harness()
    const infra = directory('directory:/infra', '基础设施', '/infra', null)
    // 实测形态（aio_studio_dev 全链迁移后的历史数据）：`基础设施` 下有一行
    // `文件管理`，它是 `type=2`、`component` 为空的「菜单目录」分组行，
    // 真页面 `文件列表` 是它的孩子（地址 `/infra/file/file`）。
    // 源码声明则是 `文件管理` 直接挂 `/infra` 下、地址 `/infra/file`。
    // 组行自己占着声明要用的地址，不接管就会两条同址，前端把 `/infra/file` 整体停用。
    await insertMenu(db, { id: 2, name: '基础设施', type: 1, path: '/infra', component: '' })
    await insertMenu(db, { id: 1243, name: '文件管理', parentId: 2, path: 'file', component: '' })
    await insertMenu(db, { id: 1090, name: '文件列表', parentId: 1243, path: 'file', component: 'infra/file/index' })
    // 壳下面还有**另一个兄弟页面**：种子里 `文件配置`（1237）与 `文件列表` 平级，
    // 共同前缀只是壳的路径段。清除壳时它必须被上提到 `/infra` 并保持自己的相对路径。
    await insertMenu(db, { id: 1237, name: '文件配置', parentId: 1243, path: 'file-config', component: 'infra/file-config/index' })
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [2, 1243])
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [2, 1090])

    const file = declaration({
      metaId: '@example/items:infra-file',
      name: '文件管理',
      component: 'infra/file/index',
      path: 'file',
      parentMetaId: 'directory:/infra',
    })
    const fileConfig = declaration({
      metaId: '@example/items:infra-file-config',
      name: '文件配置',
      component: 'infra/file-config/index',
      path: 'file-config',
      parentMetaId: 'directory:/infra',
    })
    expect(await service.synchronize(catalogOf([infra, file, fileConfig]))).toBe(3)

    // 认领的是**真页面行**（1090，它带着组件），不是空壳组行 1243：
    // 页面被搬到声明地址 `/infra/file`、挂到 `/infra` 目录下，menu_id 不换
    // （否则角色授权与页内按钮会一起失效）。
    const kept = await readMenu(db, 1090)
    expect(kept?.component).toBe('infra/file/index')
    expect(kept?.path).toBe('file')
    expect(kept?.parentId).toBe(2)
    // 空壳组行 1243 被删除；它上面的授权并到真页面行。
    expect(await readMenu(db, 1243)).toBeNull()
    expect(await readRoleMappings(db)).toEqual([{ roleId: 2, menuId: 1090 }])
    // 兄弟页面 1237 仍在自己那一行上，被上提到 `/infra` 而不是缩进成 1090 的孩子：
    // 挂到 1090 下面会让侧栏多一层「文件管理 › 文件配置」，地址还会变成 /infra/file/file-config。
    const sibling = await readMenu(db, 1237)
    expect(sibling?.parentId).toBe(2)
    expect(sibling?.path).toBe('file-config')
    // 全表只剩三条行（目录 + 两个页面），没有第二行还能拼出 `/infra/file`。
    expect(await countMenus(db)).toBe(3)
  })

  test('种子里「菜单目录」组行把真页面藏在下一层时，页面被认领并搬到声明地址', async () => {
    const { db, service } = await harness()
    // 实测形态（`aio_studio_dev` 从零迁移 + 同步后的历史数据，2026-12-05）：
    // 每棵「菜单目录」组行（`type=2`、空 `component`）下面藏着真页面，相对路径挂在组行之后 ——
    // 于是页面地址是 `/infra/file/file`、`/infra/log/api-access-log`，而源码声明要的是
    // `/infra/file`、`/infra/api-access-log`。
    //
    // 认领判据必须是 component（页面在构建里唯一），不能是地址：地址对不上恰恰是要修的东西。
    // 按地址认不到旧行时的症状是「每次同步都新插一行」，旧行还留在组行下面。
    await insertMenu(db, { id: 2, name: '基础设施', type: 1, path: '/infra', component: '' })
    await insertMenu(db, { id: 1243, name: '文件管理', parentId: 2, path: 'file', component: '' })
    await insertMenu(db, { id: 1090, name: '文件列表', parentId: 1243, path: 'file', component: 'infra/file/index' })
    await insertMenu(db, { id: 1237, name: '文件配置', parentId: 1243, path: 'file-config', component: 'infra/file-config/index' })
    await insertMenu(db, { id: 1083, name: 'API 日志', parentId: 2, path: 'log', component: '' })
    await insertMenu(db, { id: 1078, name: '访问日志', parentId: 1083, path: 'api-access-log', component: 'infra/api-access-log/index' })
    await query(db, 'INSERT INTO role_menu_mapping (role_id, menu_id) VALUES (?, ?)', [2, 1090])

    const infra = directory('directory:/infra', '基础设施', '/infra', null)
    const file = declaration({ metaId: '@example/items:infra-file', name: '文件管理', component: 'infra/file/index', path: 'file', parentMetaId: 'directory:/infra' })
    const fileConfig = declaration({ metaId: '@example/items:infra-file-config', name: '文件配置', component: 'infra/file-config/index', path: 'file-config', parentMetaId: 'directory:/infra' })
    const accessLog = declaration({ metaId: '@example/items:infra-api-access-log', name: 'API 访问日志', component: 'infra/api-access-log/index', path: 'api-access-log', parentMetaId: 'directory:/infra' })
    expect(await service.synchronize(catalogOf([infra, file, fileConfig, accessLog]))).toBe(4)

    // 三页都留在原来的 menu_id 上（授权不丢），父级与相对路径被搬到声明值。
    for (const [id, path] of [[1090, 'file'], [1237, 'file-config'], [1078, 'api-access-log']] as const) {
      const row = await readMenu(db, id)
      expect(row?.parentId).toBe(2)
      expect(row?.path).toBe(path)
    }
    expect(await readRoleMappings(db)).toEqual([{ roleId: 2, menuId: 1090 }])
    // 声明地址上的空壳组行 1243 被清掉；`API 日志` 组行留着也不会再出现在侧栏
    // （没有 component 就没有路由，`buildNavigation` 按不可达过滤）。
    expect(await readMenu(db, 1243)).toBeNull()
    // 没有多插出来的页面行：总数 = 目录 1 + 三个页面 + 未声明的组行 1。
    expect(await countMenus(db)).toBe(5)
  })
})

describe('空库首次同步', () => {
  test('一个组件挂多个画布页时按 URL 末段认领，空库首同步不会 400', async () => {
    const { db, service } = await harness()
    const scada = directory('directory:/scada', '组态', '/scada', null)
    // 种子/迁移建了十条画布页，全部用同一个组件 `scada/published/index`：
    // `V20261222_100000__system_page_canvas_menu.sql` 等按「组件 + 路由末段 = 画面 code」
    // 的约定写入，所以组件相同、路径不同。空库里它们一条 metadata 行都没有。
    const canvasPages = [
      [9000000000031, '岗位管理（画布）', 'post-page'],
      [9000000000032, '角色管理（画布）', 'role-page'],
      [9000000000033, '部门管理（画布）', 'dept-page'],
      [9000000000034, '租户管理（画布）', 'tenant-page'],
      [9000000000035, '租户套餐（画布）', 'tenant-package-page'],
      [9000000000036, '登录日志（画布）', 'login-log-page'],
      [9000000000037, '操作日志（画布）', 'operate-log-page'],
      [9000000000038, '邮件账号（画布）', 'mail-account-page'],
      [9000000000039, '邮件模版（画布）', 'mail-template-page'],
      [9000000000040, '邮件记录（画布）', 'mail-log-page'],
    ] as const
    for (const [id, name, code] of canvasPages) {
      await insertMenu(db, {
        id, name, parentId: 9000000000020, path: `/scada/${code}`, component: 'scada/published/index',
      })
    }

    // 源码只声明一条「已发布页面」（`v-meta` 带 hidden: true，路径 `published`）。
    // 修前 `matchesLegacyPage` 只比 component，这条声明会一次认领十行，
    // `legacy.length > 1` → 400「菜单声明匹配到多个旧菜单」，整批回滚；
    // 症状是首次入库后侧栏一条菜单都没有、登录同步每轮都失败。
    const published = declaration({
      metaId: '@example/scada:scada-published',
      packageName: '@example/scada',
      name: '已发布页面',
      component: 'scada/published/index',
      path: 'published',
      parentMetaId: scada.metaId,
      visible: false,
    })
    expect(await service.synchronize(catalogOf([scada, published], ['@example/scada']))).toBe(2)

    // 认领的是末段相同的那一行（9000000000031 由画布页先建，但它是 post-page），
    // 十行画布页原样保留 —— 它们不是这条声明的页面，不该被重复行清理误删。
    const rows = await query(db, 'SELECT id, path FROM system_menu WHERE component = ? ORDER BY id',
      ['scada/published/index'])
    const paths = rows.rows.map((row) => String(row.path))
    // 十行画布页原样保留（它们不是这条声明的页面），声明自己落成一条新行。
    for (const [, , code] of canvasPages) expect(paths).toContain(`/scada/${code}`)
    expect(paths).toContain('published')
    expect(paths).toHaveLength(canvasPages.length + 1)
    const metadata = await readMetadata(db)
    // 声明的 metadata 行挂在它自己那条新行上；十行画布页仍是无主旧行（它们没人声明），
    // 那条声明也就没有「认领别人的菜单」。
    const declared = await query(db, 'SELECT id, visible FROM system_menu WHERE path = ?', ['published'])
    // 目录自己也有一行 metadata（`host:directory:/scada`），按 id 筛出这条声明的。
    const publishedMetadata = metadata.filter((row) => row.id === 'host:@example/scada:scada-published')
    expect(publishedMetadata.map((row) => row.menuId)).toEqual([Number(declared.rows[0]!.id)])
    // `v-meta.hidden: true` 建的菜单默认隐藏（侧栏不显示，但路由与授权都在）。
    expect(declared.rows[0]!.visible).toBe(0)
  })

  test('同一地址的两条旧行仍按冲突报错，不静默二选一', async () => {
    const { db, service } = await harness()
    // 两条旧行都必须**解析成同一个完整地址**：一条靠父目录拼出 `scada/published`，
    // 另一条直接写绝对路径。只把 path 都写成 `published` 但父级悬空，会让其中一条
    // 解析成空串，按现行判据（`matchesLegacyPage` 要求 rowUrl 非空）就不算同址 ——
    // 那样测的就不是「同址冲突」，而是一条认不到的同组件行。
    await insertMenu(db, { id: 9000000000020, name: '组态', type: 1, path: '/scada', component: '' })
    await insertMenu(db, { id: 21, name: '旧页 A', path: 'published', component: 'scada/published/index', parentId: 9000000000020 })
    await insertMenu(db, { id: 22, name: '旧页 B', path: '/scada/published', component: 'scada/published/index', parentId: 7 })
    await expect(service.synchronize(catalogOf([
      directory('directory:/scada', '组态', '/scada', null),
      declaration({
        metaId: '@example/scada:scada-published',
        packageName: '@example/scada',
        name: '已发布页面',
        component: 'scada/published/index',
        // 父级是 `/scada` 目录，页面自己的相对路径只写末段 `published`：
        // 两条旧行解析出的完整地址都必须是 `scada/published`，冲突才是真的同址冲突。
        path: 'published',
        parentMetaId: 'directory:/scada',
      }),
    ], ['@example/scada']))).rejects.toThrow('菜单声明匹配到多个旧菜单')
  })
})

describe('目录校验与并发', () => {
  test('非法声明在事务外被拒，库里什么都没写', async () => {
    const { db, service } = await harness()
    const invalid = catalogOf([declaration({ name: '   ' })])
    let caught: unknown
    try {
      await service.synchronize(invalid)
    } catch (error) {
      caught = error
    }
    expectValidationError(caught, '菜单名称为空')
    expect(await countMenus(db)).toBe(0)
    expect(await readMetadata(db)).toHaveLength(0)
  })

  test('同步持锁期间第二个请求立刻拿到「正在同步」而不是排队', async () => {
    const handle = await openSqlite()
    opened.push(handle)
    const db = handle.db
    // 两个 service 各持一把锁对象，但**锁本身跟着 `db` 走**：同一个 `Db` 就是同一把锁，
    // 这正是生产里同进程两个并发请求的样子（每请求一个 service 实例）。
    const first = new MenuCatalogService(db, new DatabaseMenuCatalogLock(db))
    const second = new MenuCatalogService(db, new DatabaseMenuCatalogLock(db))

    let release: () => void = () => {}
    // 用 `db.tryLock` 直接占住键 —— 与 `DatabaseMenuCatalogLock` 转发的是同一个入口。
    const holding = db.tryLock('system-menu-catalog', () => new Promise<void>((resolve) => {
      release = resolve
    }))

    let caught: unknown
    try {
      await second.synchronize(catalogOf([declaration()]))
    } catch (error) {
      caught = error
    }
    // 立刻失败而不是排队：同步要整表读写，排队只会把一次并发变成长事务。
    expectValidationError(caught, '菜单目录正在同步，请重试')
    // 被拒的那次没有写任何东西。
    expect(await countMenus(db)).toBe(0)

    release()
    await holding
    expect(await first.synchronize(catalogOf([declaration()]))).toBe(1)
  })

  test('同一个 menu_id 被两个声明争抢时报冲突，不是静默覆盖', async () => {
    const { db, service } = await harness()
    // 先占一行：`menu_id` 恰好等于待写入声明派生出的稳定编号，且没有任何元数据行。
    const identity = 'host:@example/items:items'
    const taken = stableMenuId(identity)
    await insertMenu(db, { id: taken, name: '别人占的', path: '/other', component: 'other/index' })

    let caught: unknown
    try {
      await service.synchronize(catalogOf([declaration()]))
    } catch (error) {
      caught = error
    }
    expectValidationError(caught, `菜单 ID 冲突：${identity}`)
    // 冲突发生在写之前，那行不能被改动。
    expect((await readMenu(db, taken))?.name).toBe('别人占的')
  })
})

describe('人工覆盖的持久化形状', () => {
  test('defaults / overrides / applied 三个 JSON 列分别记录源码值、人工值、上次生效值', async () => {
    const { db, service } = await harness()
    await service.synchronize(catalogOf([declaration({ componentName: 'ItemsPage' })]))
    const menuId = stableMenuId('host:@example/items:items')

    const defaults = await readMetadataValues(db, menuId, 'defaults')
    expect(defaults['name']).toBe('设备')
    expect(defaults['componentName']).toBe('ItemsPage')
    expect(defaults['visible']).toBe('true')
    // 首次同步没有人手改过，覆盖为空，生效值等于默认值。
    expect(await readMetadataValues(db, menuId, 'overrides')).toEqual({})
    expect(await readMetadataValues(db, menuId, 'applied')).toEqual(defaults)

    // 管理员改了一行：只有真正变了的字段进 overrides。
    await editMenu(db, menuId, { name: '人工名' })
    await service.synchronize(catalogOf([declaration({ componentName: 'ItemsPage' })]))
    expect(await readMetadataValues(db, menuId, 'overrides')).toEqual({ name: '人工名' })
    const applied = await readMetadataValues(db, menuId, 'applied')
    expect(applied['name']).toBe('人工名')
    expect(applied['sort']).toBe('1')

    // 重置把 overrides 清空、applied 回到 defaults。
    await service.reset(menuId)
    expect(await readMetadataValues(db, menuId, 'overrides')).toEqual({})
    expect(await readMetadataValues(db, menuId, 'applied')).toEqual(defaults)
  })

  test('unchanged 判定包含 defaults：只改 componentName 也要落库', async () => {
    const { db, service } = await harness()
    await service.synchronize(catalogOf([declaration({ componentName: 'ItemsPage' })]))
    const menuId = stableMenuId('host:@example/items:items')
    expect((await readMenu(db, menuId))?.componentName).toBe('ItemsPage')

    // `componentName` 是「前端组件名」，改了它必须写库 —— 少了那条比较，
    // 名字变了但 active/applied/overrides 都没变，`unchanged` 会误判成「不用写」。
    await service.synchronize(catalogOf([declaration({ componentName: 'RenamedPage' })]))
    expect((await readMenu(db, menuId))?.componentName).toBe('RenamedPage')
    expect((await readMetadataValues(db, menuId, 'defaults'))['componentName']).toBe('RenamedPage')
  })

  test('已停用的行在重同步时不会被反复重写', async () => {
    const { db, service } = await harness()
    await service.synchronize(catalogOf([declaration()]))
    const menuId = stableMenuId('host:@example/items:items')
    await service.synchronize(catalogOf([], []))
    const stopped = await readMenu(db, menuId)
    expect(stopped?.visible).toBe(false)

    // 再同步一次空的声明：已经「停用且没有变化」，不该再重写一遍。
    // 用一个早于当前时间的哨兵钉住「没被重写」，比比较两次 nowText() 更严格
    // （后者在同一秒内相等，即使真的重写了也看不出来）。
    await query(db, 'UPDATE system_menu SET update_time = ? WHERE id = ?', ['2020-01-01 00:00:00', menuId])
    await service.synchronize(catalogOf([], []))
    const again = await readMenu(db, menuId)
    expect(again?.visible).toBe(false)
    expect(again?.createTime).toBe(stopped?.createTime)
    expect(again?.updateTime).toBe('2020-01-01 00:00:00')
  })

  /**
   * 2026-11-21：`studio/packages/biz/iot-workorder` 整包删除（维修 / 保养 / 巡检 / 抄表 14 个页面）。
   *
   * 删包前 README 里写着「保留这个包是为了现有菜单行有人接管，否则同步会把目录判成无人声明」。
   * 这条用例钉住删包之后真正的行为：声明消失 ⇒ 页面行停用、目录行跟着停用、
   * 元数据保留且不再 active，而且**人工覆盖层一条不动** —— 覆盖层正是「不会被复活」的依据。
   *
   * 反向保护：如果哪天同步改成「声明消失就删行」，这里会因为读不到行而红；
   * 如果真的删了行，下一次同步会按 metaId upsert 回 `visible = true`，与迁移里
   * 「停用不删行」的口径冲突。
   */
  test('页面包整体删除后：页面与目录一起停用，停留停用态，人工覆盖原样保留', async () => {
    const { db, service } = await harness()
    const repair = directory('directory:/Repair', '维修管理', '/Repair', null)
    const faultList = declaration({
      metaId: '@example/workorder:Repair-faultList',
      packageName: '@example/workorder',
      name: '故障上报记录',
      component: 'Repair/faultList/index',
      path: 'faultList',
      parentMetaId: repair.metaId,
    })
    const repairTask = declaration({
      metaId: '@example/workorder:Repair-repair-task',
      packageName: '@example/workorder',
      name: '维修任务',
      component: 'Repair/repair-task/index',
      path: 'repair-task',
      parentMetaId: repair.metaId,
    })
    const withWorkorder = catalogOf([repair, faultList, repairTask], ['@example/workorder'])
    expect(await service.synchronize(withWorkorder)).toBe(3)

    const repairId = stableMenuId('host:directory:/Repair')
    const faultId = stableMenuId('host:@example/workorder:Repair-faultList')
    const taskId = stableMenuId('host:@example/workorder:Repair-repair-task')
    expect((await readMenu(db, repairId))?.visible).toBe(true)
    expect((await readMenu(db, faultId))?.visible).toBe(true)

    // 退役迁移在这里做过的事：把停用状态钉进 overrides（模拟 `V20261113_180000` 的覆盖层）。
    for (const id of [repairId, faultId, taskId]) {
      await query(db, 
        'UPDATE system_menu_metadata SET overrides = ? WHERE menu_id = ?',
        [JSON.stringify({ visible: 'false' }), id],
      )
      await query(db, 
        'UPDATE system_menu SET visible = ? WHERE id = ?',
        [0, id],
      )
    }
    const overridesBefore = await readMetadataValues(db, faultId, 'overrides')

    // 整包删除：声明里一条都不剩。
    expect(await service.synchronize(catalogOf([], []))).toBe(0)

    // 页面：仍然停用，行还在（没被删）。
    expect((await readMenu(db, faultId))?.visible).toBe(false)
    expect((await readMenu(db, faultId))?.visible).toBe(false)
    expect((await readMenu(db, taskId))?.visible).toBe(false)
    // 目录：子页面全停用，所以目录也停用，不留空壳。
    expect((await readMenu(db, repairId))?.visible).toBe(false)
    expect((await readMenu(db, repairId))?.visible).toBe(false)

    // 覆盖层原样保留：这是「删行必复活、钉住才安全」里钉住的那一半。
    expect(await readMetadataValues(db, faultId, 'overrides')).toEqual(overridesBefore)

    // 重复同步若干次仍然停用 —— 不会因为「已移除」分支被反复翻回。
    await service.synchronize(catalogOf([], []))
    await service.synchronize(catalogOf([], []))
    expect((await readMenu(db, faultId))?.visible).toBe(false)
    expect((await readMenu(db, repairId))?.visible).toBe(false)
    // 元数据仍在（否则重装会丢掉全部覆盖），但已标成 inactive。
    const metadata = await readMetadata(db)
    expect(metadata.length).toBe(3)
    expect(metadata.every((row) => row.active === false)).toBe(true)
  })
})

describe('显式隐藏的菜单：库里的 path 存在性优先于组件名', () => {
  test('声明显式隐藏、同地址旧行换了组件名时，认领旧行并保持隐藏', async () => {
    const { db, service } = await harness()
    // 旧行的组件名已经对不上（页面重新实现过、或种子写的是旧组件），但地址就是
    // 用户收藏与菜单声明的身份。显式隐藏的页面必须先按地址认领，否则同步会新建
    // 一条 visible 默认 true 的行，管理员关掉的入口在每次重启后复活。
    await insertMenu(db, {
      id: 33, name: '个人中心', path: '/profile', component: 'legacy/profile/index', visible: true,
    })
    const hiddenProfile = declaration({
      metaId: '@example/items:profile',
      name: '个人中心',
      component: 'scada/profile/index',
      path: '/profile',
      visible: false,
    })
    expect(await service.synchronize(catalogOf([hiddenProfile]))).toBe(1)

    const row = await readMenu(db, 33)
    expect(row?.component).toBe('scada/profile/index')
    expect(row?.visible).toBe(false)
    // 旧行的 `visible:true` 是旧默认值，不是「管理员要它显示」的人工意图。
    // 旧行的 `visible:true` 没有被记成人工覆盖（`component` 会被记一条，但生效值
    // 永远取源码，见 `decideOverrides` 第三支的既有行为）。
    expect((await readMetadataValues(db, 33, 'overrides'))['visible']).toBeUndefined()
    expect(await countMenus(db, "type = 2 AND trim(path, '/') = 'profile'")).toBe(1)
  })

  test('声明可见、同地址旧行被显式关掉时，新行继承隐藏而不是复活一条可见入口', async () => {
    const { db, service } = await harness()
    await insertMenu(db, {
      id: 34, name: '个人中心（旧）', path: '/profile', component: 'legacy/profile/index', visible: false,
    })
    // 同一地址上两条历史重复行（旧同步反复插出来的形状）：判据是「path 存在且被关掉」，
    // 不是「恰好一行」。只要还有一行写着关闭，这个入口就是管理员关过的。
    await insertMenu(db, {
      id: 36, name: '个人中心（更旧）', path: '/profile', component: 'legacy/profile/v0', visible: false,
    })
    const profile = declaration({
      metaId: '@example/items:profile',
      name: '个人中心',
      component: 'scada/profile/index',
      path: '/profile',
      visible: true,
    })
    expect(await service.synchronize(catalogOf([profile]))).toBe(1)

    const declaredId = stableMenuId('host:@example/items:profile')
    expect((await readMenu(db, declaredId))?.visible).toBe(false)
    expect(await readMetadataValues(db, declaredId, 'overrides')).toEqual({ visible: 'false' })
    // 同址旧行被重复行清理删掉，侧栏不会出现两条 /profile。
    expect(await readMenu(db, 34)).toBeNull()
    expect(await readMenu(db, 36)).toBeNull()
    expect(await countMenus(db, "type = 2 AND trim(path, '/') = 'profile'")).toBe(1)
  })

  test('源码从可见改成显式隐藏时，旧的 visible:true 覆盖不再把页面顶回侧栏', async () => {
    const { db, service } = await harness()
    const visibleManifest = catalogOf([declaration({ metaId: '@example/items:profile', path: '/profile' })])
    await service.synchronize(visibleManifest)
    const menuId = stableMenuId('host:@example/items:profile')
    // 模拟旧版本/人工操作把 `visible:true` 钉进了覆盖层（真实库里的
    // `scada-profile` 就是这一形态：`overrides = {"visible":"true"}`）。
    await query(db, 'UPDATE system_menu_metadata SET overrides = ? WHERE menu_id = ?', [
      JSON.stringify({ visible: 'true' }), menuId,
    ])

    await service.synchronize(catalogOf([
      declaration({ metaId: '@example/items:profile', path: '/profile', visible: false }),
    ]))
    expect((await readMenu(db, menuId))?.visible).toBe(false)
    expect(await readMetadataValues(db, menuId, 'overrides')).toEqual({})
  })

  test('源码换了地址：没有元数据的旧行上的人工隐藏跟着同一条声明走', async () => {
    const { db, service } = await harness()
    // 种子/旧同步留下的一行，地址是旧的，但组件仍是这一页。管理员已把它关掉
    // （`visible = false`）。源码把地址从 `/old-profile` 换到 `/new-profile`：
    // 认领这一行时只允许丢掉旧 `path`（地址是身份），**不能**丢掉人工隐藏，
    // 否则换地址这个动作会把管理员关掉的入口重新放回侧栏。
    await insertMenu(db, {
      id: 35, name: '个人中心', path: '/old-profile', component: 'items/profile/index', visible: false,
    })
    const profile = declaration({
      metaId: '@example/items:profile',
      name: '个人中心',
      component: 'items/profile/index',
      path: '/new-profile',
      visible: true,
    })
    expect(await service.synchronize(catalogOf([profile]))).toBe(1)

    expect((await readMenu(db, 35))?.path).toBe('/new-profile')
    expect((await readMenu(db, 35))?.visible).toBe(false)
    expect(await readMetadataValues(db, 35, 'overrides')).toEqual({ visible: 'false' })
    // 只换地址，不新增第二条：同一页在路由里只能挂一个地址。
    expect(await countMenus(db, "type = 2 AND trim(path, '/') IN ('old-profile', 'new-profile')")).toBe(1)
  })

  test('源码换了地址：已有元数据时的人工隐藏也保留，不被新地址的默认值顶开', async () => {
    const { db, service } = await harness()
    const visibleManifest = catalogOf([declaration({
      metaId: '@example/items:profile', component: 'items/profile/index', path: '/old-profile',
    })])
    await service.synchronize(visibleManifest)
    const menuId = stableMenuId('host:@example/items:profile')
    // 管理员在列表里关掉「导航栏显示」（与 `MenuWriteService.update` 写的是同一列）。
    await editMenu(db, menuId, { visible: false })

    await service.synchronize(catalogOf([declaration({
      metaId: '@example/items:profile', component: 'items/profile/index', path: '/new-profile',
    })]))
    expect((await readMenu(db, menuId))?.path).toBe('/new-profile')
    expect((await readMenu(db, menuId))?.visible).toBe(false)
    expect(await readMetadataValues(db, menuId, 'overrides')).toEqual({ visible: 'false' })
  })
})

describe('「导航栏显示」：源码默认值 vs 人工覆盖（列表开关与视图表单同一个字段）', () => {
  test('视图表单保存 visible=false，导航真的隐藏，重同步不被源码默认值吃回去', async () => {
    const { db, service } = await harness()
    const manifest = catalogOf([declaration({ componentName: 'ItemsPage' })])
    await service.synchronize(manifest)
    const menuId = stableMenuId('host:@example/items:items')
    // 建成时跟随源码默认值（`v-meta.hidden` 的 `visible: true`）。
    expect((await readMenu(db, menuId))?.visible).toBe(true)

    // 管理员在**视图表单**里关掉「导航栏显示」并提交整份可编辑字段
    // （`updateMenu({ id, ...menuWriteData(formData) })` 等价于下面这次 UPDATE：
    // `visible` 与 name/path/sort 一起被标记为已加载，于是记进 overrides）。
    await query(
      db,
      'UPDATE system_menu SET visible = ?, name = ? WHERE id = ?',
      [0, '设备', menuId],
    )
    await service.synchronize(manifest)
    expect((await readMenu(db, menuId))?.visible).toBe(false)
    // 人工覆盖留住了这一列 —— 包升级/重装都不会把它翻回「显示」。
    expect((await readMetadataValues(db, menuId, 'overrides'))['visible']).toBe('false')

    // 从列表那一列直接点开关，走的是同一列、同一个写入口。
    await query(db, 'UPDATE system_menu SET visible = ? WHERE id = ?', [1, menuId])
    await service.synchronize(manifest)
    expect((await readMenu(db, menuId))?.visible).toBe(true)
    expect((await readMetadataValues(db, menuId, 'overrides'))['visible']).toBe('true')

    // 「恢复默认」是唯一能回到源码值的入口。
    expect(await service.reset(menuId)).toBe(true)
    expect((await readMenu(db, menuId))?.visible).toBe(true)
  })
})
