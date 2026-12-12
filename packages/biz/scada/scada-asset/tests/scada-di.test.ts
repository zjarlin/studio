import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { ApiController } from '@zjarlin/platform-http/backend'
import {
  ScadaActionService,
  ScadaAssetController,
  ScadaAssetRepository,
  ScadaAssetService,
  ScadaFlowService,
  ScadaPageRepository,
  ScadaPageService,
  ScadaPreviewService,
  ScadaRuntimeRepository,
  ScadaRuntimeService,
} from '../backend/index.ts'
import { GLOBAL_TENANT_ID } from '../shared/index.ts'
import { insertAsset, openScadaSqlite, type ScadaDatabase } from './support/database.ts'

/**
 * `scada-asset` 的 **DI 装配**测试。
 *
 * 这个文件守的不是业务语义（那两份 `*-service.test.ts` 在守），而是「Controller
 * 确实由容器装配，注入的服务读的是宿主绑定的那条连接」。少了它，以后有人把
 * `@Single(ApiController)` 改回 `scadaAssetHttpPlugin(new ScadaPageService(new
 * ScadaPageRepository(db)))`、或者把 `@inject(GRM_DB)` 写掉，业务用例依然全绿 ——
 * 因为它们直接 `new`，根本不走容器。
 *
 * 迁移前的形态正是那个样子（宿主 `assembly.ts` 里三行手工 `new`），所以这不是
 * 假想的风险：那种写法在 `options.db` 换成 ts-grm 的 `Db` 之后类型上直接不成立，
 * 而**类型报错发生在装配处**，离功能包的用例很远。
 *
 * 五条断言各自对应一个真实后果：
 *
 * 1. `getAll(ApiController)` 能拿到它 —— 这是宿主「不维护 import 清单」的前提；
 * 2. `routeKey` 与 Kotlin 逐字一致 —— 适配器按它做最长前缀匹配；
 * 3. `routeApp.routes` 由实现反查，四十三条实现 + 零条 reserved，一条不多不少 ——
 *    reserved 少一条就是「匿名探测拿到 404」，多一条就是「已实现的又列了一遍」
 *    （`defineHttpPlugin` 会当场抛错）；
 * 4. 九个 provider 都以**类自身**为 token 且是单例 —— 仓库与服务各解析两次
 *    必须是同一个对象，否则每请求多开一次事务；
 * 5. 注入的连接就是宿主绑的那条 —— 读到的是真库里的行，不是空壳。
 */

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const database = await openScadaSqlite()
  opened.push(database)
  const { db } = database
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, db)
  return { root, db }
}

describe('/iot/scada-asset 的 DI 装配', () => {
  test('Controller 由 @Single(ApiController) 登记，getAll 能拿到且 routeKey 对得上', async () => {
    const { root } = await harness()

    // 按类取（理由见 `system-post/tests/post-di.test.ts` 同名用例）：
    // `getAll(ApiController)` 是全局多绑定，会顺带构造别的包的 Controller。
    const controller = root.di.get(ScadaAssetController)
    expect(controller).toBeInstanceOf(ScadaAssetController)
    expect(controller.routeKey).toBe('/iot/scada-asset')
  })

  test('路由表由实现反查：四十三条实现 + 零条 reserved', async () => {
    const { root } = await harness()
    const controller = root.di.get(ScadaAssetController)

    const specs = controller.routeApp.routes
      .map((route) => `${route.method} ${route.path}`)
      .sort()
    // 四十一条实现：发布页读侧三条 + 发布页写侧两条（发布 / 回滚）+ 运行态三条
    // （读 / 写 / 位号历史）+ 资产库状态一条 +
    // 画面整批保存一条 + 删除资产一条 +
    // 回收站一条 + 变更历史两条 + 图元读侧四条（目录本身 + 回收站 + 变更历史两条；
    // 后三条共用 `ScadaAssetService` 的 `symbolsOnly` 分支）+ 图元写侧三条
    // （保存 / 归档 / 恢复）+ 单条资产保存一条（`PUT /resource`，八种 kind 共用）+
    // 归档资产恢复一条（`POST /restore-resource`，八种 kind 共用）+ 接口两条
    // （`GET /apis/:code` 取一条声明的内容、`POST /default-apis` 补齐九条内置声明）+
    // 流程两条（列表 / 打开）+ 点表六条（同一路径的 `GET` 导出 / `POST` 校验 /
    // `PUT` 保存，变量与函数各一套）+ 工程包三条（`GET` 导出 / `POST /preview` 预览 /
    // `POST` 导入）+ 图元包三条（同一组方法，`symbolsOnly` 为真）+ 节点求值两条
    // （`POST /preview` 变量/函数试算、`POST /control-preview` FBD/SFC 试算，R3.50）+
    // 画面动作一条（`POST /actions`，R3.51）+ 流程执行一条
    // （`POST /flows/:code/run`，R3.52 —— 43 条里的最后一条）。
    for (const implemented of [
      'GET /iot/scada-asset/pages/resolve',
      'GET /iot/scada-asset/pages/:code',
      'GET /iot/scada-asset/pages/:code/history',
      'POST /iot/scada-asset/pages',
      'POST /iot/scada-asset/pages/:code/rollback',
      'GET /iot/scada-asset/runtime',
      'PUT /iot/scada-asset/runtime',
      'GET /iot/scada-asset/history',
      'GET /iot/scada-asset/state',
      'PUT /iot/scada-asset/drawings',
      'POST /iot/scada-asset/delete-resource',
      'GET /iot/scada-asset/archived',
      'GET /iot/scada-asset/changes',
      'GET /iot/scada-asset/changes/:changeId',
      'GET /iot/scada-asset/symbols',
      'GET /iot/scada-asset/symbols/archived',
      'GET /iot/scada-asset/symbols/changes',
      'GET /iot/scada-asset/symbols/changes/:changeId',
      'PUT /iot/scada-asset/symbols',
      'POST /iot/scada-asset/symbols/delete',
      'POST /iot/scada-asset/symbols/restore',
      'PUT /iot/scada-asset/resource',
      'POST /iot/scada-asset/restore-resource',
      'GET /iot/scada-asset/apis/:code',
      'POST /iot/scada-asset/default-apis',
      'GET /iot/scada-asset/flows',
      'GET /iot/scada-asset/flows/:code',
      'GET /iot/scada-asset/variable-table',
      'POST /iot/scada-asset/variable-table',
      'PUT /iot/scada-asset/variable-table',
      'GET /iot/scada-asset/function-table',
      'POST /iot/scada-asset/function-table',
      'PUT /iot/scada-asset/function-table',
      'GET /iot/scada-asset/bundle',
      'POST /iot/scada-asset/bundle',
      'POST /iot/scada-asset/bundle/preview',
      'GET /iot/scada-asset/symbols/bundle',
      'POST /iot/scada-asset/symbols/bundle',
      'POST /iot/scada-asset/symbols/bundle/preview',
      'POST /iot/scada-asset/preview',
      'POST /iot/scada-asset/control-preview',
      'POST /iot/scada-asset/actions',
      'POST /iot/scada-asset/flows/:code/run',
    ]) {
      expect(specs).toContain(implemented)
    }
    // reserved 与 Kotlin `IotScadaAssetController.installEndpoints()` 同一批，
    // 现在**是空的**：43 条端点全部实现（R3.52 接上最后一条
    // `POST /flows/{code}/run`）。
    //
    // 空数组也要断言而不是删掉这一段：`mergeRoutes()` 在「实现与 reserved 重叠」
    // 时会抛，而一条被误加进 reserved 的端点会让它的匿名探测静默变 404 ——
    // 那正是这张表存在的意义（「已注册但未实现」与「已实现」必须能分辨）。
    //
    // 两处「这个宿主没有那个能力」留在**服务层**而不是这里：`POST /actions` 的
    // 四种 `type` 与流程的 `DEVICE_READ` / `DEVICE_WRITE` 都回显式 400 并写明缺什么
    // —— 它们是「已注册、处理器在」，与「路由不存在 / 回 NOT_HANDLED」是两件不同的事。
    const reserved: readonly string[] = []
    for (const spec of reserved) {
      expect(specs).toContain(spec)
    }
    // 实现与 reserved **不重叠**：重叠时 `mergeRoutes()` 会抛
    // 「已实现，不能再列进 reserved」，这里是同一件事的第二道保险。
    expect(new Set(specs).size).toBe(specs.length)
    // 43 条实现 + 0 条 reserved：一条不多不少（`SCADA_PAGE_RESERVED` 现在是空表）。
    // 总数 43 是 Kotlin `installEndpoints()` 的端点数 —— 它**不**随迁移进度变化，
    // 所以这一条只守「有没有人少注册一条」，不守「迁了几条」。
    expect(specs).toHaveLength(43)
    expect(controller.routeApp.routes).toHaveLength(43)
  })

  test('九个 provider 都以类自身为 token 登记，且是单例', async () => {
    const { root } = await harness()

    // 逐行而不是一个循环 + 数组：`get<T>(token)` 的 `T` 由 token 推出来，而数组里的
    // 联合类型会退化成第一个元素的实例类型（实测 TS2345「缺少 5 个属性」——
    // 报的是 `ScadaPageService` 不是 `ScadaPageRepository`，看起来像命名冲突）。
    expect(root.di.getAll(ScadaAssetRepository)).toHaveLength(1)
    expect(root.di.get(ScadaAssetRepository)).toBe(root.di.get(ScadaAssetRepository))
    expect(root.di.getAll(ScadaAssetService)).toHaveLength(1)
    expect(root.di.get(ScadaAssetService)).toBe(root.di.get(ScadaAssetService))
    expect(root.di.getAll(ScadaPageRepository)).toHaveLength(1)
    expect(root.di.get(ScadaPageRepository)).toBe(root.di.get(ScadaPageRepository))
    expect(root.di.getAll(ScadaPageService)).toHaveLength(1)
    expect(root.di.get(ScadaPageService)).toBe(root.di.get(ScadaPageService))
    expect(root.di.getAll(ScadaRuntimeRepository)).toHaveLength(1)
    expect(root.di.get(ScadaRuntimeRepository)).toBe(root.di.get(ScadaRuntimeRepository))
    expect(root.di.getAll(ScadaRuntimeService)).toHaveLength(1)
    expect(root.di.get(ScadaRuntimeService)).toBe(root.di.get(ScadaRuntimeService))
    // 试算服务是 R3.50 加的第七个 provider：它只注入 `ScadaAssetService`，
    // 而 `TELEMETRY_LATEST` **不是** `@inject`（调用期 `resolveService`）——
    // 所以容器里没有它也能装配，这正是「浏览器内嵌后端无 worker」那种形态。
    expect(root.di.getAll(ScadaPreviewService)).toHaveLength(1)
    expect(root.di.get(ScadaPreviewService)).toBe(root.di.get(ScadaPreviewService))
    // 动作服务是 R3.51 加的第八个 provider：它注入 `ScadaAssetService` 与
    // （R3.52 起）`ScadaFlowService`，两个都是**本包自己的**单例。
    // 剩下两种「TS 宿主现在没有的能力」（设备会话 / HTTP 网关）**不注入端口**：
    // 绑一个永远不存在的端口会让「这个宿主缺什么」从一句 400 变成一次启动期异常
    // —— 那正是这条断言要防的「顺手在构造函数里多要一个依赖」。
    expect(root.di.getAll(ScadaActionService)).toHaveLength(1)
    expect(root.di.get(ScadaActionService)).toBe(root.di.get(ScadaActionService))
    // 流程服务是 R3.52 加的第九个 provider：它同样只注入 `ScadaAssetService`，
    // 遥测端口（`TELEMETRY_LATEST`）走调用期解析 —— 所以容器里没有它也能装配。
    expect(root.di.getAll(ScadaFlowService)).toHaveLength(1)
    expect(root.di.get(ScadaFlowService)).toBe(root.di.get(ScadaFlowService))
  })

  test('注入的连接就是宿主绑定的那条：读到的是真库里的行（不是空壳/副本）', async () => {
    const { root, db } = await harness()
    await insertAsset(db, {
      id: '681511170000000001',
      tenantId: GLOBAL_TENANT_ID,
      code: 'valve_01',
      name: 'valve_01',
      kind: 'SYMBOL',
      content: { category: '图元' },
    })

    const repository = root.di.get(ScadaPageRepository)
    // `@Single()` 是单例（与 Koin `single` 一致）：两次解析是同一个对象。
    expect(repository).toBe(root.di.get(ScadaPageRepository))

    // 走仓库自己的端口读一遍 —— 这条路径用的是 `@inject(GRM_DB)` 拿到的连接。
    const [symbol] = await repository.symbols(['valve_01'])
    expect(symbol?.id).toBe('681511170000000001')
    expect(symbol?.content).toEqual({ category: '图元' })

    // 同一份数据用宿主手里那条连接直接查：两边是同一个库。
    const direct = await db.connection().query<{ count: number }>(
      'SELECT COUNT(*) AS count FROM iot_scada_asset',
    )
    expect(Number(direct.rows[0]?.count)).toBe(1)
  })
})
