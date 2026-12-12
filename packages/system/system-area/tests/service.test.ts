import { createMemoryDatabase } from '@zjarlin/tgm-ext/sqlite-memory'
import { describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  AreaController,
  AreaService,
  type AreaApi,
  type AreaNode,
} from '../backend/index.ts'
import { NOT_HANDLED } from '@zjarlin/system-api/shared'
import { type HttpPlugin } from '@zjarlin/platform-http/backend'
import { Area } from '@zjarlin/entity-model/backend'
import { Db, modelOfDescriptor, namingOverridesOfDescriptors, snakeCase, type ModelDescriptor } from '@zjarlin/tgm-ext/backend'
import { grmModelOf } from '@zjarlin/entity-model/backend'

/**
 * 真 sql.js 连接上的夹具。
 *
 * 为什么要真库而不是「记录式假连接」：上一版记录 SQL 文本再断言它等于自己，
 * 那种测试在**换成 ORM 之后整段失效**（不再有手写 SQL 可断言），而它本来也拦不住
 * 真正的缺陷（列名写错、`parentId` 映射错、`select` 带上了不存在的列）。
 * 现在断言的是**行为**：树形状、编号字符串化、`0` 号节点的根语义、环校验不写库。
 *
 * `system_area` 的建表语句逐字对齐 `V20260926_110001__system_area_baseline.sql`：
 * 只有 `id / create_time / update_time / updater / creator / name / type / parent_id`。
 * 夹具**不**补 `create_time` 等列以外的东西 —— 正是「只选四列」这条要证明的事。
 */
const SCHEMA = `
CREATE TABLE system_area (
  id INTEGER PRIMARY KEY,
  create_time TEXT NOT NULL,
  update_time TEXT,
  updater INTEGER,
  creator INTEGER,
  name TEXT,
  type INTEGER NOT NULL,
  parent_id INTEGER
);
`

/**
 * 夹具：真 sql.js 内存库 + 真 ts-grm 客户端。
 *
 * 返回的是**真 `Db` 服务**（不是 `AreaDbConnection` 的替身）：`AreaService` 的入参是
 * `Pick<Db, …>`，真服务必须能传进去 —— 这本身是一条编译期证据。迁 ORM 之后这条
 * 意义更大：`Pick` 里的成员名换了，夹具与实现会一起红，而不是靠运行期才发现的
 * `undefined is not a function`。
 *
 * 方言覆盖走 `naming`（`namingOverridesOfDescriptors`）：`system_area` 不在列名
 * 例外清单里，所以这里给的是空覆盖 —— 与实际装配逐字同形。
 */
async function openDb(): Promise<{ db: Db; dispose: () => Promise<void> }> {
  const raw = createMemoryDatabase().native
  const root = new Context()
  const fiber = await root.plugin(Db, {
    driver: 'better-sqlite3',
    options: {
      sqlJsDatabase: raw,
      naming: namingOverridesOfDescriptors([AREA_DESCRIPTOR]),
    },
  })
  const db = root.grmDb as Db
  db.registerModels('area-probe', [modelOfDescriptor(AREA_DESCRIPTOR)])
  await db.ready()
  for (const statement of SCHEMA.split(';')) {
    const trimmed = statement.trim()
    if (trimmed.length > 0) {
      await db.connection().query(trimmed)
    }
  }
  return { db, dispose: async () => { await fiber.dispose() } }
}

/**
 * `system_area` 的描述符。
 *
 * 从**实体声明**投影（`grmModelOf(Area)`），不是在夹具里手写一份：手写会与装配层
 * 注册的那一份漂移，而漂移的症状是「service 在夹具里对、在真应用里 500」
 * （多一列 `no such column`、少一列 `undefined`）。生产路径上这张表由
 * `registerGrmModels()` 用同一份 `SYSTEM_ENTITIES` 注册。
 */
const AREA_DESCRIPTOR: ModelDescriptor = grmModelOf(Area)

const CATALOG: readonly (readonly [number, number | null, string, number?])[] = [
  [0, null, '全球', 0],
  [1, 0, '中国'],
  [11, 1, '北京市'],
  [2, 0, '蒙古'],
]

async function seeded(): Promise<Awaited<ReturnType<typeof openDb>>> {
  const opened = await openDb()
  for (const [id, parentId, name, type] of CATALOG) {
    await opened.db.connection().query(
      'INSERT INTO system_area (id, create_time, name, type, parent_id) VALUES (?, ?, ?, ?, ?)',
      [id, '2026-11-24 10:00:00', name, type ?? 1, parentId],
    )
  }
  return opened
}

/**
 * 读一行的 `parentId`（用例断言写库结果用）。
 *
 * 走**读端口**而不是 `platform-db` 的 `manager().getRepository(...)`：本轮之后地区包里
 * 没有 TypeORM 了，用例也不该留一条「只有测试还在用旧 ORM」的路径 —— 那会让
 * 「迁完了吗」这个问题永远答不清，而且旧路径会在某次依赖清理时静默断掉。
 */
async function areaRowOf(db: Db, id: number): Promise<{ readonly parentId: number | null } | null> {
  const row = await db.reads(db.view('Area', ['parentId'])).first({ id })
  return row as { readonly parentId: number | null } | null
}

describe('AreaService 读取', () => {
  test('树只映射真实存在的四列，不依赖 create_time', async () => {
    const { db, dispose } = await seeded()
    try {
      const tree = await new AreaService(db).tree()
      // `id = 0` 是真实节点时它就是根，国家只挂在它下面（不再按 Kotlin 的
      // 「parentId == 0 = 无父级」把每个国家额外提到顶层重新列一遍）。
      expect(tree.map((item) => item.id)).toEqual(['0'])
      expect(tree[0]?.children.map((item) => item.id)).toEqual(['1', '2'])
    } finally {
      await dispose()
    }
  })

  test('get-by-ip 把 ip 当编号查名，查不到返回 null', async () => {
    const { db, dispose } = await seeded()
    try {
      const area = new AreaService(db)
      expect(await area.nameByIp('11')).toBe('北京市')
      expect(await area.nameByIp('1101')).toBeNull()
    } finally {
      await dispose()
    }
  })

  test('面包屑返回 Kotlin 同形的三个字段', async () => {
    const { db, dispose } = await seeded()
    try {
      const breadcrumb = await new AreaService(db).breadcrumb('11')
      expect(breadcrumb.nodeId).toBe('11')
      expect(breadcrumb.nodes.map((item) => item.id)).toEqual(['0', '1', '11'])
      expect(breadcrumb.breadcrumbText).toBe('全球 / 中国 / 北京市')
    } finally {
      await dispose()
    }
  })

  test('id 与 parentId 一律是十进制字符串', async () => {
    const { db, dispose } = await seeded()
    try {
      const node: AreaNode | undefined = (await new AreaService(db).tree())[0]
      expect(node?.id).toBe('0')
      expect(typeof node?.id).toBe('string')
      const child = node?.children[0]
      expect(typeof child?.id).toBe('string')
      expect(typeof child?.parentId).toBe('string')
    } finally {
      await dispose()
    }
  })

  test('keyword 命中时保留祖先链', async () => {
    const { db, dispose } = await seeded()
    try {
      const tree = await new AreaService(db).tree('北京')
      expect(tree.map((item) => item.id)).toEqual(['0'])
      expect(tree[0]?.children[0]?.children.map((item) => item.id)).toEqual(['11'])
    } finally {
      await dispose()
    }
  })
})

describe('AreaService 写入', () => {
  test('change-parent 写父级，parentId 0 写成 NULL', async () => {
    const { db, dispose } = await seeded()
    try {
      const area = new AreaService(db)
      expect(await area.changeParent({ nodeId: '11', parentId: '0' })).toBe(true)
      const row = await areaRowOf(db, 11)
      // 「0 = 无父级」的既有语义：写进去的是 NULL，不是 0。
      expect(row?.parentId ?? null).toBeNull()
    } finally {
      await dispose()
    }
  })

  test('change-parent 拒绝成环，且不写库', async () => {
    const { db, dispose } = await seeded()
    try {
      const area = new AreaService(db)
      await expect(area.changeParent({ nodeId: '0', parentId: '11' }))
        .rejects.toThrow('不能设置自己的子节点为父节点')
      const row = await areaRowOf(db, 0)
      expect(row?.parentId ?? null).toBeNull()
    } finally {
      await dispose()
    }
  })

  test('change-parent 拒绝把不存在的节点设成父级', async () => {
    const { db, dispose } = await seeded()
    try {
      await expect(new AreaService(db).changeParent({ nodeId: '11', parentId: '999' }))
        .rejects.toThrow('树节点不存在: 999')
    } finally {
      await dispose()
    }
  })

  test('move inner 复用 changeParent，真写库', async () => {
    const { db, dispose } = await seeded()
    try {
      const area = new AreaService(db)
      expect(await area.move({ sourceId: '11', targetId: '2', dropType: 'inner' })).toBe(true)
      const row = await areaRowOf(db, 11)
      expect(row?.parentId).toBe(2)
    } finally {
      await dispose()
    }
  })

  test('move 的四条校验文案与 Kotlin 逐字一致', async () => {
    const { db, dispose } = await seeded()
    try {
      const area = new AreaService(db)
      await expect(area.move({ sourceId: '11', targetId: '1', dropType: 'sideways' }))
        .rejects.toThrow('请求参数 dropType 只能是 before、after 或 inner')
      await expect(area.move({ sourceId: '999', targetId: '1', dropType: 'inner' }))
        .rejects.toThrow('树节点不存在: 999')
      await expect(area.move({ sourceId: '11', targetId: '999', dropType: 'inner' }))
        .rejects.toThrow('树节点不存在: 999')
      await expect(area.move({ sourceId: '11', targetId: '2', dropType: 'before' }))
        .rejects.toThrow('拖拽排序仅支持同级节点')
    } finally {
      await dispose()
    }
  })

  test('move 的 before/after 同级校验通过后返回 true，不改任何行', async () => {
    const { db, dispose } = await seeded()
    try {
      // `1` 与 `2` 同级（父都是 `0`）；表里没有排序列，Kotlin 也只校验后 respond(true)。
      expect(await new AreaService(db).move({ sourceId: '1', targetId: '2', dropType: 'before' })).toBe(true)
      const row = await areaRowOf(db, 1)
      expect(row?.parentId).toBe(0)
    } finally {
      await dispose()
    }
  })
})

/**
 * 路由层用自己的 **stub `AreaApi`**，不接真 service。
 *
 * 两层测的不是一件事：service 侧证明的是「树形状与写库行为」，
 * 这里证明的是「路径/方法/参数名/文案」到 `AreaApi` 的映射 —— 包括
 * `get-by-ip` 缺参数时**不**抛错（Kotlin 的 `queryParameters[ip]` 给 `null`，
 * 于是 `data: null`）、`change-parent` 的两种编号形状都要接住。
 *
 * 接真 service 的话，`nodeId=999` 这类用例会因为「真校验先抛」而测不到路由分支 ——
 * 那正是这次迁移里发现的一个混淆点：把两层合成一层，等于两边都只测到一半。
 */
/**
 * 直接用 Controller 产出的路由树打。
 *
 * 不经过容器：这一层测的是「Controller 有哪些端点、每个端点做什么」，而装配
 * 是否正确由 `controller-di.test.ts` 单独守。直接 `new` 也让 stub 能拿到注入位
 * —— `AreaController` 的构造参数类型是契约 `AreaApi`，不是具体类。
 */
function routeOf(area: AreaApi): HttpPlugin {
  return new AreaController(area).routeApp
}

function stubArea(overrides: Partial<AreaApi> = {}): AreaApi {
  const base: AreaApi = {
    async tree(keyword) {
      return [{ id: '0', name: String(keyword ?? ''), type: 0, parentId: null, leafFlag: true, children: [] }]
    },
    async nameByIp(ip) {
      return ip === '11' ? '北京市' : null
    },
    async breadcrumb(nodeId) {
      return { nodeId, nodes: [], breadcrumbText: '' }
    },
    async changeParent(command) {
      return command.parentId === null
    },
    async move() {
      return true
    },
  }
  return { ...base, ...overrides }
}

/**
 * `new URL(url).searchParams` 在 `types: ["bun"]` 下解析到 **node:url** 的类，
 * 它缺 `toJSON`，于是不能赋给 `HttpPluginRequest.query` 的全局 `URLSearchParams`
 * （TS2741）。重新构造一次走的是全局类，形状才对得上 —— 这也是生产适配器的
 * 实际取值方式（它把 `URL` 拆开再交出去，不是直接透传 node 的实现）。
 */
function searchParamsOf(url: string): URLSearchParams {
  return new URLSearchParams(new URL(url).search)
}

describe('area 路由', () => {
  /**
   * 直接打 Elysia 应用，**不经过** `system-api` 适配器。
   *
   * 这样这一层测的就是「Controller 有哪些端点、每个端点做什么」，而
   * 信封 / 404 与 405 的区别 / 错误翻译由适配器自己的用例守 —— 两边的
   * 职责边界与生产装配一致。
   */
  /** 用例里的登录主体：只要有 `userId` / `tenantId`，路由层就放行。 */
  const AUTHORIZED = { principal: { userId: 1, tenantId: "0" }, visitTenantId: "0", accessToken: null }

  function call(
    app: HttpPlugin,
    path: string,
    method = 'GET',
    init: { query?: string; body?: unknown; rawBody?: string } = {},
  ): Promise<unknown | typeof NOT_HANDLED> {
    const url = `http://localhost/admin-api${path}${init.query === undefined ? '' : `?${init.query}`}`
    const body = init.rawBody ?? (init.body === undefined ? undefined : JSON.stringify(init.body))
    const request = new Request(url, {
      method,
      ...(body === undefined
        ? {}
        : { body, headers: { 'content-type': 'application/json' } }),
    })
    // `context` 必填，且**必须有主体**：`defineHttpPlugin` 自动装上「非匿名路由需要
    // 主体」的鉴权切面（见 `platform-http` 的 `route-auth.ts`），空上下文会得到 401。
    //
    // 这一点对用例是有价值的：以前这里给 `{}` 而端点全部 200，说明 `system-area`
    // 的读端点对匿名请求是放行的 —— 那正是这轮要消灭的形态。现在给一个登录主体，
    // 用例测的仍然是「协议与参数解析」，但它同时证明了「不能匿名读整张表」。
    return app.handle({ request, path, query: searchParamsOf(request.url), context: AUTHORIZED })
  }

  /**
   * 路由表由实现反查：五个端点各一个方法，不多不少。
   *
   * `summary` / `tags` 是**接口文档字段**（`platform-http` 把它们投影成 OpenAPI
   * operation 的 `summary` / `tags`）。它们与 `(方法, 路径)` 一起断言而不是另起一条
   * 用例：这两个键**只在声明时出现**（`RouteSpec` 的约定），因此这张表仍然是
   * 逐字证据 —— 少写一个键会让卡片标题静默回落到 `operationId`，
   * 而那件事在功能上一点痕迹都没有。
   */
  test('路由表由实现反查：五个端点各一个方法，不多不少', () => {
    const app = routeOf(stubArea())
    expect(app.routes).toEqual([
      { method: 'GET', path: '/system/area/tree', summary: '查询地区树', tags: ['地区'] },
      {
        method: 'GET',
        path: '/system/area/get-by-ip',
        summary: '按 IP 反查地区归属',
        tags: ['地区'],
      },
      {
        method: 'GET',
        path: '/system/area/breadcrumb',
        summary: '查询地区面包屑',
        tags: ['地区'],
      },
      {
        method: 'PUT',
        path: '/system/area/change-parent',
        summary: '调整地区父节点',
        tags: ['地区'],
      },
      { method: 'PUT', path: '/system/area/move', summary: '移动地区节点', tags: ['地区'] },
    ])
  })

  test('未登记的路径与方法都交回 NOT_HANDLED', async () => {
    const app = routeOf(stubArea())
    expect(await call(app, '/system/area/page')).toBe(NOT_HANDLED)
    expect(await call(app, '/system/area/tree', 'POST')).toBe(NOT_HANDLED)
  })

  test('tree 透传 keyword，get-by-ip 缺失时是空串而不是 500', async () => {
    const app = routeOf(stubArea())
    const tree = await call(app, '/system/area/tree', 'GET', { query: 'keyword=%E4%B8%9C%E5%9F%8E' })
    expect((tree as AreaNode[])[0]?.name).toBe('东城')
    expect(await call(app, '/system/area/get-by-ip')).toBeNull()
    expect(await call(app, '/system/area/get-by-ip', 'GET', { query: 'ip=11' })).toBe('北京市')
  })

  test('change-parent 接受数字与字符串两种编号形状', async () => {
    const app = routeOf(stubArea())
    expect(await call(app, '/system/area/change-parent', 'PUT', {
      body: { nodeId: 11, parentId: 0 },
    })).toBe(false)
    expect(await call(app, '/system/area/change-parent', 'PUT', {
      body: { nodeId: '11', parentId: null },
    })).toBe(true)
  })

  test('change-parent 缺字段报「不能为空」，对象值不静默字符串化', async () => {
    const app = routeOf(stubArea())
    await expect(call(app, '/system/area/change-parent', 'PUT', { body: { parentId: 0 } }))
      .rejects.toThrow('请求参数 nodeId 不能为空')
    await expect(call(app, '/system/area/change-parent', 'PUT', {
      body: { nodeId: { $gt: 0 }, parentId: 0 },
    })).rejects.toThrow('请求参数 nodeId 不能为空')
  })

  test('move 缺 dropType 时是参数错误，不是内部错误', async () => {
    const app = routeOf(stubArea())
    await expect(call(app, '/system/area/move', 'PUT', { body: { sourceId: 1, targetId: 2 } }))
      .rejects.toThrow('请求参数 dropType 不能为空')
  })

  /**
   * `call.receive<T>()` 的失败文案**只有一句**。
   *
   * 这里是本轮改掉的一处**既有偏离**，不是放松断言：两个端点用的都是
   * `call.receive<AreaChangeParentCommand>()`，与 `dept` 的 `change-parent` /
   * `move` 逐字相同的调用形态，在 `PlatformWeb.kt` 里走同一个
   * `exception<ContentTransformationException> { respondRequestBodyError() }` 分支
   * → 只剩 `请求体缺失、格式错误或 Content-Type 不受支持`。
   *
   * 旧用例断言的是 `JSON 格式非法` / `请求必须是 JSON 对象` 两句。那两句属于
   * `receiveText()` 风格的手写解析（`RuntimeCrudController` 里逐字可见），
   * Kotlin 的 area 控制器里一处都没有。来源是台账第 220 行的写侧实测表 ——
   * 那一轮打的是 TS 宿主 `:49082` 而不是 JVM 容器，于是把 TS 当时的实现
   * 当成了「JVM 的答案」，用例与实现互相印证、一起错。
   */
  test('非 JSON 请求体给「请求体缺失、格式错误或 Content-Type 不受支持」', async () => {
    const app = routeOf(stubArea())
    await expect(call(app, '/system/area/move', 'PUT', { rawBody: 'not-json' }))
      .rejects.toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('JSON 解析成功但不是对象时给同一句（receive<T> 不区分）', async () => {
    const app = routeOf(stubArea())
    await expect(call(app, '/system/area/move', 'PUT', { rawBody: '[1,2]' }))
      .rejects.toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('字面量 null 也是那一句（与 list-by-condition 的「不带条件」相反）', async () => {
    const app = routeOf(stubArea())
    await expect(call(app, '/system/area/move', 'PUT', { rawBody: 'null' }))
      .rejects.toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('Content-Type 必须是 application/json：text/plain + 合法 JSON 也拒', async () => {
    const app = routeOf(stubArea())
    // 这条是 receive<T>() 与 receiveText() 最关键的分叉：体是好的，头不对。
    const body = JSON.stringify({ sourceId: 1, targetId: 2, dropType: 'inner' })
    const request = new Request('http://localhost/admin-api/system/area/move', {
      method: 'PUT',
      body,
      headers: { 'content-type': 'text/plain' },
    })
    await expect(app.handle({
      request,
      path: '/system/area/move',
      query: searchParamsOf(request.url),
      context: AUTHORIZED,
    })).rejects.toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
    // 参数段与大小写都容忍（Ktor 的行为）。
    for (const contentType of ['application/json;charset=UTF-8', 'APPLICATION/JSON']) {
      const ok = new Request('http://localhost/admin-api/system/area/move', {
        method: 'PUT', body, headers: { 'content-type': contentType },
      })
      expect(await app.handle({
        request: ok,
        path: '/system/area/move',
        query: searchParamsOf(ok.url),
        context: AUTHORIZED,
      })).toBe(true)
    }
  })

  test('缺 Content-Type 也是那一句（脚本与探针最容易忘的一条）', async () => {
    const app = routeOf(stubArea())
    const request = new Request('http://localhost/admin-api/system/area/move', {
      method: 'PUT', body: JSON.stringify({ sourceId: 1, targetId: 2, dropType: 'inner' }),
    })
    await expect(app.handle({
      request,
      path: '/system/area/move',
      query: searchParamsOf(request.url),
      context: AUTHORIZED,
    })).rejects.toThrow('请求体缺失、格式错误或 Content-Type 不受支持')
  })

  test('错误都是平台 validation（400），不会被包成 500', async () => {
    const app = routeOf(stubArea())
    try {
      await call(app, '/system/area/move', 'PUT', { body: { sourceId: 1 } })
    } catch (error) {
      expect(isPlatformError(error)).toBe(true)
      if (isPlatformError(error)) expect(error.status).toBe(400)
      return
    }
    throw new Error('预期抛错但没有')
  })

  test('真实 service：get-by-ip 缺参数是 400（Kotlin 是 NullBody），这一层由 service 决定', async () => {
    const { db, dispose } = await seeded()
    try {
      const app = routeOf(new AreaService(db))
      // 走 stub 时 `get-by-ip` 无参数回 null；走真 service 时 `areaIdOf('')` 直接 400。
      // 两者都是「当前实现的真相」—— 前者是路由层契约，后者是 Kotlin
      // `CommonResultResponseTest` 钉住的「请求参数 ip 不能为空」。
      await expect(call(app, '/system/area/get-by-ip')).rejects.toThrow('请求参数 ip 不能为空')
    } finally {
      await dispose()
    }
  })

  test('真实 service：change-parent 指向不存在的节点是 400，不静默返回 false', async () => {
    const { db, dispose } = await seeded()
    try {
      const app = routeOf(new AreaService(db))
      await expect(call(app, '/system/area/change-parent', 'PUT', {
        body: { nodeId: 999, parentId: 0 },
      })).rejects.toThrow('树节点不存在: 999')
    } finally {
      await dispose()
    }
  })
})
