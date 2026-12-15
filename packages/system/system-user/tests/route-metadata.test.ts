import { describe, expect, test } from 'bun:test'
import { routeSpecsOf, type RouteSpec } from '@zjarlin/platform-http/backend'
import {
  deptHttpPlugin,
  menuHttpPlugin,
  permissionHttpPlugin,
  roleHttpPlugin,
  userPreferenceHttpPlugin,
  type DeptReadService,
  type DeptTreeWriteService,
  type MenuCatalogApi,
  type MenuReadService,
  type PermissionService,
  type RoleReadService,
  type RoleWriteService,
  type UserExcelService,
  type UserPreferenceService,
  type UserReadService,
  type UserWriteService,
} from '../backend/index.ts'
// `UserController` 不在 `backend/index.ts` 的导出里（它在 `backend/controllers.ts`
// 的副作用登记中，`user-route.test.ts` 也是直接从 controller 文件取）。
import { UserController } from '../backend/controller/user-controller.ts'

/**
 * `/system/{dept,role,menu,user,permission}` 与 `/system/user/{preferences,profile}` 的
 * **接口文档元数据**守卫。
 *
 * 接口库「同步后端 OpenAPI」把每个 operation 变成一张卡片：`summary` 是卡片标题、
 * `tags` 是分栏。没有 `summary` 时标题回落成 `operationId`（`get_system_dept_page`），
 * 运维看到的是一串英文；没有 `tags` 时按路径前两段分组。
 *
 * 逐条断言而不是「我补过了」，因为漏一条不会有任何编译错误 —— 只会让接口库里
 * 多一张看不懂的卡片。这与 `system-api` 的 `crudDetailOf` 把动作词表收成一份
 * 是同一件事的两面：**名字可以少写，但不该少出现**。
 *
 * 桩一律传 `{}`：`createRoutePlugin` 只注册处理器、不在构造期调用任何服务方法，
 * 所以路由表能在没有数据库的地方读出（与 `platform-http` 的 `routeSpecsOf` 同一条判据）。
 */
function metaOf(route: RouteSpec): { readonly summary: string; readonly tags: readonly string[] } {
  const summary = route.summary
  const tags = route.tags
  if (typeof summary !== 'string' || summary.trim() === '') {
    throw new Error(`${route.method} ${route.path} 没有 summary（卡片标题会回落成 operationId）`)
  }
  if (tags === undefined || tags.length === 0) {
    throw new Error(`${route.method} ${route.path} 没有 tags（分栏会回落成路径前两段）`)
  }
  return { summary, tags }
}

const stub = <T,>(): T => ({} as T)

/**
 * 每个基址的端点条数。数字是**真数**（跑一次 `routeSpecsOf(app).length` 得来，
 * 不是照抄注释）：`/system/dept` 18、`/system/role` 17、`/system/menu` 18、
 * `/system/user` 15（这个基址的 20 条里有 2 条偏好与 3 条个人资料住在别的包）。
 */
const MENU_ROUTES = 18

describe('部门 / 角色 / 菜单 / 用户 / 授权 / 偏好的文档元数据', () => {
  test('/system/dept 十八条逐条有 summary，分栏只有「部门」', () => {
    const app = deptHttpPlugin(stub<DeptReadService>(), stub<DeptTreeWriteService>())
    const routes = routeSpecsOf(app)
    expect(routes).toHaveLength(18)
    for (const route of routes) {
      expect(metaOf(route).tags).toEqual(['部门'])
    }
    const byPath = new Map(routes.map((route) => [`${route.method} ${route.path}`, route]))
    expect(metaOf(byPath.get('GET /system/dept/tree')!).summary).toBe('查询部门树')
    expect(metaOf(byPath.get('GET /system/dept/breadcrumb')!).summary).toBe('查询部门面包屑')
    expect(metaOf(byPath.get('PUT /system/dept/move')!).summary).toBe('移动部门节点')
    expect(metaOf(byPath.get('PUT /system/dept/change-parent')!).summary).toBe('调整部门父节点')
    expect(metaOf(byPath.get('POST /system/dept/create')!).summary).toBe('新建部门')
    // 六个别名 + `/page` 是同一件事的不同入口，不该出现六个叫法不同的卡片。
    for (const alias of ['/simple-list', '/list', '/list-all', '/list-simple', '/list-all-simple',
      '/list-by-condition']) {
      expect(metaOf(byPath.get(`GET /system/dept${alias}`)!).summary).toBe('查询部门列表')
    }
  })

  test('/system/role 十七条：七项 CRUD + 六个别名 + 一条 POST 条件查询 + 三条 Excel', () => {
    const app = roleHttpPlugin(stub<RoleReadService>(), stub<RoleWriteService>())
    const routes = routeSpecsOf(app)
    expect(routes).toHaveLength(17)
    for (const route of routes) {
      expect(metaOf(route).tags).toEqual(['角色'])
    }
    const byPath = new Map(routes.map((route) => [`${route.method} ${route.path}`, route]))
    expect(metaOf(byPath.get('GET /system/role/export-excel')!).summary).toBe('导出角色 Excel')
    expect(metaOf(byPath.get('GET /system/role/get-import-template')!).summary).toBe('下载角色导入模板')
    expect(metaOf(byPath.get('POST /system/role/import')!).summary).toBe('导入角色')
    // Excel 三条的 `rawResponse` / `rawBody` 与文档字段是**并集**：丢了 `rawResponse`
    // 文件字节会被套信封（前端 `.data` 变 `undefined`），丢了 `rawBody` 上传体不会转发。
    expect(byPath.get('GET /system/role/export-excel')!.rawResponse).toBe(true)
    expect(byPath.get('GET /system/role/get-import-template')!.rawResponse).toBe(true)
    expect(byPath.get('POST /system/role/import')!.rawBody).toBe(true)
  })

  test('/system/menu 十八条里两个 SIMPLE_LIST 别名与 /list 不是同一条卡片', () => {
    const app = menuHttpPlugin(stub<MenuReadService>(), stub<MenuCatalogApi>())
    const routes = routeSpecsOf(app)
    expect(routes).toHaveLength(MENU_ROUTES)
    for (const route of routes) {
      expect(metaOf(route).tags).toEqual(['菜单'])
    }
    const byPath = new Map(routes.map((route) => [`${route.method} ${route.path}`, route]))
    // 两个别名共用一个说法（Kotlin 两处都是 `findSimpleList()`）。
    expect(metaOf(byPath.get('GET /system/menu/simple-list')!).summary).toBe('查询菜单列表')
    expect(metaOf(byPath.get('GET /system/menu/list-all-simple')!).summary).toBe('查询菜单列表')
    // `/list` 是 `MenuServiceImpl.findList` 这个**另一个**服务方法（含隐藏项），
    // 不是 SIMPLE_LIST 别名 —— 六个别名那套照抄过来会让这张卡片说错话。
    expect(metaOf(byPath.get('GET /system/menu/list')!).summary).toBe('查询菜单列表（含隐藏项）')
    expect(metaOf(byPath.get('POST /system/menu/metadata/sync')!).summary).toBe('同步菜单目录元数据')
  })

  test('/system/user 十五条：七项 CRUD + 两个别名 + 两条用户独有动作 + 三条 Excel', () => {
    const controller = new UserController(
      stub<UserReadService>(),
      stub<UserWriteService>(),
      stub<UserExcelService>(),
    )
    const app = controller.routeApp
    const routes = routeSpecsOf(app)
    // 比角色少一条：用户**没有** `list` / `list-all` / `list-simple` 这三个别名
    // （见下面两条 `has` 断言），用户只有 `list-all-simple` 与 `simple-list`。
    expect(routes).toHaveLength(15)
    for (const route of routes) {
      expect(metaOf(route).tags).toEqual(['用户'])
    }
    const byPath = new Map(routes.map((route) => [`${route.method} ${route.path}`, route]))
    // `update-password` / `update-status` 不在 `CrudOperation` 的十二个动作里，
    // 它们各自在注册行上写 summary —— 但分栏仍是这一份（见上一条循环）。
    expect(metaOf(byPath.get('PUT /system/user/update-password')!).summary).toBe('重置用户密码')
    expect(metaOf(byPath.get('PUT /system/user/update-status')!).summary).toBe('修改用户状态')
    // 用户**只有两个**别名（`list-all-simple` / `simple-list`），多一条就是 404→401 的偏差。
    expect(byPath.has('GET /system/user/list')).toBe(false)
    expect(byPath.has('GET /system/user/list-all')).toBe(false)
  })

  test('/system/permission 五条全是授权命令（CRUD 词表里没有「授权」）', () => {
    const app = permissionHttpPlugin(stub<PermissionService>())
    const routes = routeSpecsOf(app)
    expect(routes).toHaveLength(5)
    for (const route of routes) {
      expect(metaOf(route).tags).toEqual(['授权'])
    }
  })

  test('/system/user/preferences 两条归「设置中心」而不是「用户」', () => {
    const app = userPreferenceHttpPlugin(stub<UserPreferenceService>())
    const routes = routeSpecsOf(app)
    expect(routes).toHaveLength(2)
    for (const route of routes) {
      expect(metaOf(route).tags).toEqual(['设置中心'])
    }
    expect(routes.map((route) => metaOf(route).summary)).toEqual([
      '读取当前用户的偏好设置',
      '保存当前用户的偏好设置',
    ])
  })
})
