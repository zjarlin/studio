import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { Db, GRM_DB } from '@zjarlin/tgm-ext/backend'
import { ApiController, routeSpecsOf, type AnyElysia } from '@zjarlin/platform-http/backend'
import { SIMPLE_LIST_ALIASES } from '@zjarlin/system-api/backend'
import {
  AssetRoutes,
  DeviceCategoryController,
  DeviceController,
  ProductCategoryController,
  ProductController,
} from '../controller/asset-controller.ts'

/**
 * 四组端点（86 条）的**文档元数据**守卫。
 *
 * 这一份守的不是业务语义、也不是端点存在性（`asset-controller.ts` 的文件头那张矩阵
 * 另有匿名矩阵对拍），而是接口库里**看得见**的那两格：卡片标题（`summary`）与分栏
 * （`tags`）。少了它们不会报错 —— 接口库会拿 `operationId` 兜底，于是侧边栏出现
 * `get_iot_device_page` 这种卡片，而没人会在编译期发现。
 *
 * ## 为什么断言的是「路由表」而不是渲染出来的文档
 *
 * `RouteSpec.summary` / `.tags` 是**唯一**进文档的通道（`platform-http` 的
 * `routesOf()` 从 `hooks.detail` 读，`openapi.ts` 再投影成 operation 的
 * `summary` / `tags`）。渲染那一层已有 `platform-http/tests/openapi.test.ts` 逐格钉住，
 * 这里只需要证明「本包的 86 条全都声明了」，两段合起来才闭环。
 *
 * ## 六条断言各挡一类实际会发生的退化
 *
 * 1. **条数**：产品 21、设备 29（含两条供电拓扑字典与六条供电拓扑）、两个分类各 18，合计 86。给路由加 `detail` 时
 *    顺手把某条 `.get()` 写成两次、或者循环注册的别名掉了 `app =` 赋值，症状都是
 *    条数变化；而端点表同时被匿名矩阵对着 182 的 JVM 打，条数一错那边会红成
 *    「401/404 不一致」，离真正的原因很远。
 * 2. **每条都有 `summary`，且标题里没有路径片段**：出现 `iot` / 连字符说明有人把
 *    `displayName` 写成了路径末段。
 * 3. **`tags` 恒为 `['物联网资产']`**：四组共用一栏。一端点一栏会把侧边栏打散，
 *    而这件事在任何类型检查里都看不出来。
 * 4. **动作词表逐条对齐**：48 条（4 × 12）标题逐字比一遍，包括「`/list-by-condition`
 *    是同名不同方法的两条、GET 那条要叫『查询 X 列表』而不是『按条件查询 X』」。
 * 5. **Excel 三条的两个开关没被 `detail` 覆盖掉**：`export-excel` /
 *    `get-import-template` 必须仍是 `rawResponse`，`import` 必须仍是 `rawBody`；
 *    同时两个分类**一条都不能有**（契约里它们的 `excel` 是 `null`）。开关丢了不报错
 *    —— 症状是响应体被多套一层 JSON 信封、上传体不被转发。
 * 6. **四个 Controller 认领的是 `AssetRoutes` 的那四条链本身**（`toBe`，不是「结构
 *    相同的一份」）：有人改成在薄壳里重建一份路由，前面五条仍会全绿。
 * 7. **两条供电拓扑字典只在设备链上**：`nodeType` / `recent-addresses` 是
 *    `IotDeviceController.installIotDeviceCatalogOperations` 注册的，产品链与两个
 *    分类链都没有。多注册一条同样是「匿名 404 变 401」的泄露。
 */

/** 装好的根与它的清理函数（`afterEach` 统一收口）。 */
const disposed: (() => Promise<void>)[] = []

afterEach(async () => {
  while (disposed.length > 0) {
    await disposed.pop()?.()
  }
})

/** 四条基址在本文件里的名字；顺序即断言顺序。 */
const ROUTE_KEYS = [
  '/iot/product',
  '/iot/device',
  '/iot/product-category',
  '/iot/device-category',
] as const

/**
 * 四组基址各自的 `(方法, 路径)` 条数：产品 21、设备 23，两个分类各 18。
 *
 * 差的正好是 Excel 三条（`export-excel` / `get-import-template` / `import`）——
 * 契约里只有 `iotProduct` / `iotDevice` 有 `excel` 段，两个分类是 `null`
 * （见 `asset-controller.ts` 的文件头矩阵）。所以这三个数字不是「顺便记下的现状」：
 * 分类上多出 Excel 等于向未授权方泄露一条本不存在的端点（匿名探测会从 404 变 401），
 * 产品/设备少一条等于接口库里少一张卡片而没有任何编译错误。
 *
 * 数量级也与文件头那张矩阵一致：86 = 21 + 29 + 18 + 18 条相对路径。
 */
const ROUTE_COUNTS: Readonly<Record<(typeof ROUTE_KEYS)[number], number>> = {
  '/iot/product': 21,
  '/iot/device': 29,
  '/iot/product-category': 18,
  '/iot/device-category': 18,
}

/**
 * 装一个真容器：`AssetRoutes` 的三个 Service 都要 `@inject(GRM_DB)`。
 *
 * 库用内存 sql.js 且**不建表、不种子**：本文件只读路由表，任何一条断言都不该碰库。
 * 之所以还是绑一个**真** `Db` 而不是 `{} as never`：`AssetExcelService` 的构造函数
 * 会拿它建 `LowcodeContractResolver`，桩对象能过构造，但一旦有人把取值挪到构造期，
 * 桩就会让用例红在「undefined 不是对象」而不是给出可读的原因。
 */
async function harness(): Promise<{ readonly root: Context; readonly routes: AssetRoutes }> {
  const root = new Context()
  await root.plugin(InversifyBackend)
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: { sqlJsDatabase: createMemoryDatabase().native },
  })
  disposed.push(async () => {
    await fiber.dispose()
  })
  // `root.grmDb` 是 `Db` 服务在 Cordis 上的实例（`static provide = 'grmDb'`）；
  // 绑给 `GRM_DB` 之后三个 Service 的 `@inject(GRM_DB)` 才解析得到。
  root.di.bindInstance(GRM_DB, root.grmDb)
  return { root, routes: root.di.get(AssetRoutes) }
}

/** 四条链按基址索引，断言里按 `ROUTE_KEYS` 顺序读。 */
function routeAppsOf(routes: AssetRoutes): Readonly<Record<string, AnyElysia>> {
  return {
    '/iot/product': routes.productHttpPlugin,
    '/iot/device': routes.deviceHttpPlugin,
    '/iot/product-category': routes.productCategoryHttpPlugin,
    '/iot/device-category': routes.deviceCategoryHttpPlugin,
  }
}

/** 官方 Elysia 实例的路由表由 `app.routes` 推导，文档字段在 `hooks.detail`。 */
const specsOf = (app: AnyElysia) => routeSpecsOf(app)

/** 分栏名；四组共用，写成一个常量而不是四处字面量。 */
const ASSET_TAG = '物联网资产'

describe('四组端点的文档元数据', () => {
  test('四条链的路由条数是 21 / 29 / 18 / 18（合计 86）', async () => {
    const { routes } = await harness()
    const apps = routeAppsOf(routes)

    const counts = ROUTE_KEYS.map((key) => specsOf(apps[key]!).length)
    expect(counts).toEqual(ROUTE_KEYS.map((key) => ROUTE_COUNTS[key]))
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(86)
  })

  test('每条路由都有非空 summary，且标题里不含路径片段', async () => {
    const { routes } = await harness()
    const apps = routeAppsOf(routes)

    const missing: string[] = []
    const leaking: string[] = []
    for (const key of ROUTE_KEYS) {
      for (const route of specsOf(apps[key]!)) {
        const id = `${route.method} ${route.path}`
        // `summary` 在没声明时**根本不出现**（`routesOf()` 只在有值时写键），
        // 所以这里判的是 `undefined`，不是空串兜底。
        if (typeof route.summary !== 'string' || route.summary.trim() === '') missing.push(id)
        // 路径片段进标题的两种典型写法：抄了 `operationId` 的 `iot_...`、
        // 或把 `displayName` 写成 `product-category`。
        else if (/iot|product-category|device-category|_/.test(route.summary)) leaking.push(`${id} → ${route.summary}`)
      }
    }
    expect({ missing, leaking }).toEqual({ missing: [], leaking: [] })
  })

  test('每条路由的 tags 恒为 ["物联网资产"]（四组共用一栏）', async () => {
    const { routes } = await harness()
    const apps = routeAppsOf(routes)

    const wrong: string[] = []
    for (const key of ROUTE_KEYS) {
      for (const route of specsOf(apps[key]!)) {
        if (JSON.stringify(route.tags) !== JSON.stringify([ASSET_TAG])) {
          wrong.push(`${route.method} ${route.path} → ${JSON.stringify(route.tags)}`)
        }
      }
    }
    expect(wrong).toEqual([])
  })

  test('动作词表逐条对齐：CRUD 九格 + 图树四格 + Excel 三格', async () => {
    const { routes } = await harness()
    const apps = routeAppsOf(routes)

    /**
     * 一条链上 `方法 相对路径 → summary`。
     *
     * 键里**必须带方法**：`/list-by-condition` 在这一族里是**两条**路由
     * （`POST` 是条件查询、`GET` 是六个别名之一），只用路径当键会让后注册的那条
     * 覆盖前一条 —— 于是「POST 的标题是条件查询」这条断言永远看不到真值。
     */
    const summariesOf = (key: (typeof ROUTE_KEYS)[number]): Map<string, string> =>
      new Map(specsOf(apps[key]!).map((route) => [
        `${route.method} ${route.path.slice(key.length)}`,
        route.summary ?? '',
      ]))

    for (const [key, displayName] of [
      ['/iot/product', '产品'],
      ['/iot/device', '设备'],
      ['/iot/product-category', '产品分类'],
      ['/iot/device-category', '设备分类'],
    ] as const) {
      const summaries = summariesOf(key)
      const expected: Record<string, string> = {
        'GET /page': `分页查询${displayName}`,
        'GET /get': `按主键查询${displayName}`,
        'POST /list-by-condition': `按条件查询${displayName}`,
        'POST /create': `新建${displayName}`,
        'POST /upsert': `新建或更新${displayName}`,
        'PUT /update': `修改${displayName}`,
        'DELETE /delete': `删除${displayName}`,
        'DELETE /delete-list': `批量删除${displayName}`,
        // 图/树四条不是 CRUD：`crudDetailOf` 那张九宫格里没有它们。
        'GET /tree': `查询${displayName}树`,
        'GET /graph': `查询${displayName}关系图`,
        'PUT /move': `移动${displayName}节点`,
        'PUT /change-parent': `调整${displayName}父节点`,
      }
      for (const [route, summary] of Object.entries(expected)) {
        expect({ key, route, summary: summaries.get(route) })
          .toEqual({ key, route, summary })
      }

      // 六个别名与 `/page` 是同一件事的不同入口（旧 Avue 页面用 `/list`、选择器用
      // `/list-all-simple`），接口库里该是同一张卡片的六个地址。别名清单直接用
      // `system-api` 导出的那一份，不在这里再抄一遍 —— 抄的那份少一个也不会报错。
      // 其中 `GET /list-by-condition` 与上面的 `POST` 同名不同方法，两条都要在。
      for (const alias of SIMPLE_LIST_ALIASES) {
        expect({ key, alias, summary: summaries.get(`GET ${alias}`) })
          .toEqual({ key, alias, summary: `查询${displayName}列表` })
      }
    }
  })

  test('设备链两条供电拓扑字典端点的标题，且产品链与分类链上一条都没有', async () => {
    const { routes } = await harness()
    const apps = routeAppsOf(routes)

    const device = new Map(specsOf(apps['/iot/device']!).map((route) => [
      `${route.method} ${route.path}`,
      route.summary ?? '',
    ]))
    expect({
      nodeType: device.get('GET /iot/device/nodeType'),
      recentAddresses: device.get('GET /iot/device/recent-addresses'),
      topology: device.get('GET /iot/device/topology'),
      tree: device.get('GET /iot/device/treeWithDevice'),
      saveNode: device.get('POST /iot/device/topology-node'),
      editNode: device.get('PUT /iot/device/topology-node'),
      deleteNode: device.get('DELETE /iot/device/topology-node'),
      fastNode: device.get('POST /iot/device/fast-node'),
    }).toEqual({
      nodeType: '查询供电拓扑设备类型',
      recentAddresses: '查询最近使用的设备地址',
      topology: '查询供电拓扑图',
      tree: '查询供电拓扑树',
      saveNode: '新建供电拓扑节点',
      editNode: '编辑供电拓扑节点',
      deleteNode: '删除供电拓扑节点',
      fastNode: '快速创建供电拓扑',
    })

    // 冻结 JVM 只把它们注册在设备链上（`IotDeviceController.installEndpoints`）。
    // 产品链多一条会让匿名探测从 404 变成 401，等于对外泄露不存在的端点。
    const deviceOnlyPaths = ['/nodeType', '/recent-addresses', '/topology', '/treeWithDevice', '/topology-node', '/fast-node']
    for (const key of ['/iot/product', '/iot/product-category', '/iot/device-category'] as const) {
      const paths = specsOf(apps[key]!).map((route) => route.path)
      expect({
        key,
        leaked: deviceOnlyPaths.filter((suffix) => paths.some((path) => path.endsWith(suffix))),
      }).toEqual({ key, leaked: [] })
    }
  })

  test('Excel 三条只挂产品与设备，且 rawResponse / rawBody 没被 detail 覆盖掉', async () => {
    const { routes } = await harness()
    const apps = routeAppsOf(routes)

    for (const [key, displayName] of [['/iot/product', '产品'], ['/iot/device', '设备']] as const) {
      const byPath = new Map(specsOf(apps[key]!).map((route) => [route.path, route]))
      expect({
        export: byPath.get(`${key}/export-excel`)?.rawResponse,
        template: byPath.get(`${key}/get-import-template`)?.rawResponse,
        import: byPath.get(`${key}/import`)?.rawBody,
        exportSummary: byPath.get(`${key}/export-excel`)?.summary,
        templateSummary: byPath.get(`${key}/get-import-template`)?.summary,
        importSummary: byPath.get(`${key}/import`)?.summary,
      }).toEqual({
        export: true,
        template: true,
        import: true,
        exportSummary: `导出${displayName} Excel`,
        templateSummary: `下载${displayName}导入模板`,
        importSummary: `导入${displayName}`,
      })
    }

    // 两个分类的契约里 `excel` 是 `null`：多出这三条会让匿名探测从 404 变成 401。
    for (const key of ['/iot/product-category', '/iot/device-category'] as const) {
      expect(specsOf(apps[key]!).filter((route) => /excel|import/.test(route.path))).toEqual([])
    }
  })

  test('四个 Controller 各自认领一条链，routeKey 与基址逐字一致', async () => {
    const { root } = await harness()

    /**
     * 先按**本包的四条 routeKey** 收窄，再断言「恰好四个」。
     *
     * ## 为什么要收窄（这是一个真缺陷的修法，不是放宽）
     *
     * 修前这里是 `expect(root.di.getAll(ApiController)).toHaveLength(4)` ——
     * 那条断言假设「容器里只有本包的 Controller」。而 `ApiController` 是一个
     * **全局** token：`InversifyBackend` 在构造时把当时 `@Single(ApiController)`
     * 的注册表一次性装进容器，别的功能包（`iot-assembly`、`system-message` …）
     * 一旦被同一个进程加载，它们也算进来。
     *
     * | 跑法 | 修前 |
     * | --- | --- |
     * | 只跑本包 | 绿（4 个） |
     * | 与别的包合并跑（`bun test <多个包目录>`）| **红**（十几个） |
     *
     * 实测：`bun test packages/biz/iot/iot-device/backend/tests/ …` 绿，
     * 加上 `tgm-ext` 与 `system-contract-crud` 两个目录就红。而「合并跑」正是
     * 全量门禁的跑法 —— 于是这条用例长期在门禁里红着，谁也不看它。
     *
     * ## 为什么最后改成「按类逐个取」而不是「getAll 再 filter」
     *
     * 收窄只解决了「数量不对」，没解决**实例化别人**这一半。`getAll(ApiController)`
     * 会把容器里每一个 `@Single(ApiController)` 都构造一遍 —— 包括别的功能包的。
     * 于是本组会替别人负连带责任，实测合并跑时红在：
     *
     * ```
     * system-contract-crud: 契约目录快照没有被绑定 …
     *   at new ContractOperationController (contract-operation-controller.ts:89)
     *   at getAll (…ServiceResolutionManager.js)
     * ```
     *
     * 那条错误与产品/设备的路由表毫无关系。按类取（`get(ProductController)` …）
     * 只构造本包的四个，别人的依赖不参与；而「有没有多出一个认领本包基址的
     * Controller」这件事由 `routeAppsOf()` 的端点冲突检测在**装配期**保证
     * （同一个端点两个属主会直接抛），不需要用例再数一遍全局注册表。
     */
    const mine = [
      root.di.get(ProductController),
      root.di.get(DeviceController),
      root.di.get(ProductCategoryController),
      root.di.get(DeviceCategoryController),
    ]
    expect(mine.every((controller) => controller instanceof ApiController)).toBe(true)
    expect(mine.map((controller) => controller.routeKey).sort()).toEqual([...ROUTE_KEYS].sort())
    expect(mine.map((controller) => controller.constructor.name)).toEqual([
      'ProductController',
      'DeviceController',
      'ProductCategoryController',
      'DeviceCategoryController',
    ])
    // 四个薄壳拿到的就是 `AssetRoutes` 的那四条链（同一个实例，不是重建的一份）。
    const routes = root.di.get(AssetRoutes)
    expect(root.di.get(ProductController).routeApp).toBe(routes.productHttpPlugin)
    expect(root.di.get(DeviceController).routeApp).toBe(routes.deviceHttpPlugin)
    expect(root.di.get(ProductCategoryController).routeApp).toBe(routes.productCategoryHttpPlugin)
    expect(root.di.get(DeviceCategoryController).routeApp).toBe(routes.deviceCategoryHttpPlugin)
  })
})
