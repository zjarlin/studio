/**
 * `/iot/scada-asset` 的旧协议路由（发布页读侧三条 + 运行态三条 + 资产库状态一条 +
 * 删除资产一条 + 画面整批保存一条 + 回收站一条 + 变更历史两条 + 图元读侧四条 +
 * 图元写侧三条 + 资产保存一条 + 接口两条 + 流程两条 + 点表六条 + 发布写侧两条 +
 * 工程包与图元包各三条 + 节点求值两条 + 画面动作一条）。
 *
 * ## 为什么这里直接是 Elysia
 *
 * 全部端点用 `defineRouteApp` 表达，它内部就是 `new Elysia({ prefix })`
 * （`packages/common/infra/platform-http/backend/route-app.ts` 的 `ELYSIA_OPTIONS`），
 * 端点是 `app.get(...)` 链式注册的，`routes` 由 `app.routes` 反查 —— 不再有
 * 「手抄一张端点表」的可能。适配器（`system-api` 的 `LegacyHttpApplication`）
 * 只剩信封、错误翻译、鉴权次序与 404/405 判定。
 *
 * 形态与 `PostController` / `AreaController` 一致：`@Single(ApiController)` +
 * `@inject` 三个服务 + 构造期建 `routeApp`，宿主只写
 * `root.di.useService(ScadaAssetController).routeApp`。
 *
 * ## 端点表与 Kotlin `IotScadaAssetController` 的对应
 *
 * | Kotlin | 这里 | 本轮 |
 * | --- | --- | --- |
 * | `GET /pages/resolve` | `GET /pages/resolve` | 实现 |
 * | `GET /pages/{code}` | `GET /pages/:code` | 实现 |
 * | `GET /pages/{code}/history` | `GET /pages/:code/history` | 实现 |
 * | `POST /pages` | `POST /pages` | 实现（发布页面：新修订 + 不可变快照 + 聚合乐观锁） |
 * | `POST /pages/{code}/rollback` | `POST /pages/:code/rollback` | 实现（回滚＝再发一版，被回滚那版逐字节不变） |
 * | `GET /runtime` | `GET /runtime` | 实现 |
 * | `PUT /runtime` | `PUT /runtime` | 实现（配置提交，带聚合锁与乐观锁） |
 * | `GET /history` | `GET /history` | 实现（位号采样历史，31 天窗口 + 右开区间） |
 * | `PUT /drawings` | `PUT /drawings` | 实现（画面整批替换 + 布局写回，聚合乐观锁） |
 * | `GET /state` | `GET /state` | 实现（删除的响应体就是它） |
 * | `POST /delete-resource` | `POST /delete-resource` | 实现（画布「删除资产」） |
 * | `GET /archived` | `GET /archived` | 实现（回收站按类型分页） |
 * | `GET /changes` | `GET /changes` | 实现（资产变更历史分页） |
 * | `GET /changes/{changeId}` | `GET /changes/:changeId` | 实现（某一版的内容快照） |
 * | `GET /symbols` | `GET /symbols` | 实现（全局图元目录，文案是「需要图元查看权限」） |
 * | `GET /symbols/archived` | `GET /symbols/archived` | 实现（图元回收站分页，kind 固定 `SYMBOL`） |
 * | `GET /symbols/changes` | `GET /symbols/changes` | 实现（图元变更历史，不按租户过滤） |
 * | `GET /symbols/changes/{changeId}` | `GET /symbols/changes/:changeId` | 实现（图元某一版的内容快照） |
 * | `PUT /symbols` | `PUT /symbols` | 实现（图元保存：新建/改写，含快照版本核验） |
 * | `PUT /resource` | `PUT /resource` | 实现（单条资产保存，八种 kind 共用；画面走 `/drawings`） |
 * | `POST /symbols/delete` | `POST /symbols/delete` | 实现（图元归档，判全库引用） |
 * | `POST /symbols/restore` | `POST /symbols/restore` | 实现（图元恢复） |
 * | `GET /flows` | `GET /flows` | 实现（流程列表，`content` 不进列表） |
 * | `GET /flows/{code}` | `GET /flows/:code` | 实现（单个流程，含文档正文） |
 * | `GET /apis/{code}` | `GET /apis/:code` | 实现（接口声明内容，只回裸 `content`） |
 * | `POST /default-apis` | `POST /default-apis` | 实现（补齐九条内置接口声明，幂等） |
 * | `GET /variable-table` | `GET /variable-table` | 实现（变量点表导出，26 列 TSV） |
 * | `GET /function-table` | `GET /function-table` | 实现（函数点表导出，6 列 TSV） |
 * | `POST /variable-table` | `POST /variable-table` | 实现（点表校验：只回计划，不写库） |
 * | `PUT /variable-table` | `PUT /variable-table` | 实现（点表保存：整批校验通过才写，带聚合乐观锁） |
 * | `POST /function-table` | `POST /function-table` | 实现（同上，函数表） |
 * | `PUT /function-table` | `PUT /function-table` | 实现（同上，函数表） |
 * | `GET /symbols/bundle` | `GET /symbols/bundle` | 实现（图元包导出：滤掉内置图元、`layout` 恒 `{}`） |
 * | `POST /symbols/bundle` | `POST /symbols/bundle` | 实现（图元包导入：只能装 SYMBOL、不带布局） |
 * | `POST /symbols/bundle/preview` | `POST /symbols/bundle/preview` | 实现（图元包导入计划，只读） |
 * | `GET /bundle` | `GET /bundle` | 实现（工程包导出：整库 + 布局，引用写成位号标识） |
 * | `POST /bundle` | `POST /bundle` | 实现（工程包导入：先发号再还原引用） |
 * | `POST /bundle/preview` | `POST /bundle/preview` | 实现（工程包导入计划，与提交同一份判定） |
 * | `POST /preview` | `POST /preview` | 实现（变量/函数试算，草稿不落库） |
 * | `POST /control-preview` | `POST /control-preview` | 实现（FBD/SFC 试算，读已保存版本） |
 * | `POST /actions` | `POST /actions` | 实现（六种动作：四种执行、两种显式 400） |
 * | `POST /flows/{code}/run` | `POST /flows/:code/run` | 实现（流程执行：十一类节点，设备两类显式 400） |
 *
 * 四十三条端点**全部实现**，`SCADA_PAGE_RESERVED` 现在是空数组。
 *
 * reserved 原本的语义是「路由存在、处理器回 `NOT_HANDLED`」：适配器因此对匿名请求回
 * 401、对带令牌请求回 404 `请求地址不存在`（与迁移前一致）。**不能干脆不注册** ——
 * 那一条会变成 404，外部就能靠 401/404 的差别把「哪些端点还没迁」读出来。
 * 空表之后这套机制仍然保留（常量与分支都还在）：万一将来要临时摘掉某条端点，
 * 是「往数组里加一行」，而不是「改适配器」。
 *
 * ## 动态段为什么不读 Elysia 的 `params.code`
 *
 * 与 `system-runtime-crud/backend/route.ts` 顶部同一条理由（那里有一张实测表）：
 * bun 1.4.2 + elysia 下 `/x/a%2Fb` 的 `params.code` 是 `"a%2Fb"`（**没解码**），
 * 而 `/x/%E0%A4%A` 与 `/x/%zz` 是 `undefined`（解码失败被丢掉）。
 * 后两种在 JVM 上给的是 400 `页面标识以小写字母开头…`，`undefined` 会让它退化成
 * 「页面标识非法」以外的形状（甚至 500）。所以从转发请求的 URL 原文里取段、
 * 自己 `decodeURIComponent`，解不开就保留原文交给 service 的 `PAGE_CODE_PATTERN`
 * 判 400 —— 与 Ktor 的次序一致（路由先匹配、再在处理器里校验形状）。
 */
import {
  ApiController,
  defineRouteApp,
  receiveJsonBody,
  requirePrincipalOf,
  type RouteApp,
  type RouteSpec,
} from '@zjarlin/platform-http/backend'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  convertToInt32,
  convertToInt64,
  LEGACY_BODY_SHAPE_ERROR,
  legacyBodyBool,
  legacyBodyId,
  legacyBodyInt,
  legacyBodyLong,
  legacyBodyText,
  legacySingleParameter,
  type LegacyRouteDetail,
} from '@zjarlin/system-api/backend'
import type {
  ScadaBundle,
  ScadaBundleAsset,
  ScadaControlPreviewInput,
  ScadaDrawingSave,
  ScadaFlowRunView,
  ScadaPagePublish,
  ScadaPageRollback,
  ScadaPreviewInput,
  ScadaResourceDelete,
  ScadaResourceRestore,
  ScadaResourceSave,
  ScadaRuntimeActionInput,
  ScadaRuntimeActionType,
  ScadaRuntimeConfiguration,
  ScadaSecurityRequest,
  ScadaTableInput,
  ScadaTableSave,
} from '../shared/index.ts'
import { ACTION_TYPES, ScadaActionService } from './asset-action.ts'
import { ScadaAssetService } from './asset-service.ts'
import { ScadaFlowService } from './asset-flow.ts'
import { ScadaPreviewService } from './asset-preview.ts'
import { ScadaPageService } from './page-service.ts'
import { ScadaRuntimeService } from './runtime-service.ts'

/** 与 Kotlin `IotScadaAssetController.routeKey` 逐字一致。 */
const ROUTE_KEY = '/iot/scada-asset'

/**
 * 接口库里的分栏名（OpenAPI `tags`）。
 *
 * 四十三条端点**共用**同一个词：它们在页面上本来就是「组态工程」一个工作区的
 * 若干面板（画布 / 图元库 / 点表 / 工程包 / 流程），一端点一栏会把侧边栏
 * 打散成四十三项。分栏要少而稳定，理由与 `system-logger` 的四张日志表同款。
 */
const DOC_TAG = '组态资产'

/**
 * 一条端点的文档字段，直接喂给 `defineRouteApp` 的 `{ detail }`。
 *
 * ## 为什么不复用 `crudDetailOf` 的动作词表
 *
 * 那九句是「新建 / 分页查询 / 导出…」+ 对象名，对应的是**同一张表的标准 CRUD**。
 * 这四十三条里一条 CRUD 都没有：`PUT /drawings` 是整批替换、`POST /bundle/preview`
 * 是只读计划、`POST /flows/:code/run` 是跑一遍流程。硬套词表只会得到
 * 「新建组态资产」「分页查询组态资产」这种标题 —— 那是**错的**，而且错得很安静
 * （编译通过、用例通过，只有接口库里那几张卡片的标题说不通）。
 *
 * 所以这里只收一句话：对象与动作都由调用点在注册那一行写清楚，改路径时
 * 说明就在旁边（见 `RouteMeta.summary` 的注释）。
 */
function assetDetailOf(summary: string): LegacyRouteDetail {
  return { summary, tags: [DOC_TAG] }
}

/**
 * 页面标识在路径里的段下标（0 起，按 `/` 切）。
 *
 * 转发进来的路径是**去掉 `API_PREFIX` 之后**的（`platform-http` 的 `urlOf`），
 * 所以 `/iot/scada-asset/pages/<code>` 切出来是
 * `['', 'iot', 'scada-asset', 'pages', '<code>']` —— 标识在第 **4** 段。
 *
 * 写错下标不会报错：取到 `scada-asset` 之后 `PAGE_CODE_PATTERN` 恰好也过不了，
 * 于是每条请求都变成 400「页面标识非法」或落进 `notFound`，看起来像「路由没注册」。
 */
const PAGE_CODE_SEGMENT = 4

/**
 * `/iot/scada-asset/changes/{changeId}` 的段号。
 *
 * `split('/')` 得到 `['', 'iot', 'scada-asset', 'changes', '{changeId}']` ——
 * `changeId` 是第 4 段（索引 4），与 `PAGE_CODE_SEGMENT` 恰好同号但**含义不同**：
 * 两者都是「路径最后一个静态段之后的那一段」，改了任一路径都要一起核对。
 */
const CHANGE_ID_SEGMENT = 4

/**
 * `/iot/scada-asset/symbols/changes/{changeId}` 的段号。
 *
 * 与上面两个**不同号**：`split('/')` 得到
 * `['', 'iot', 'scada-asset', 'symbols', 'changes', '{changeId}']` —— `changeId`
 * 是第 **5** 段。照抄 `CHANGE_ID_SEGMENT`（4）会取到 `'changes'` 这个字面量，
 * 症状是每条请求都回 400「变更标识无效」，看着像「参数没传」。
 */
const SYMBOL_CHANGE_ID_SEGMENT = 5

/**
 * `GET /flows/{code}` 里 `code` 的段号（索引 4）。
 *
 * `/iot/scada-asset/flows/{code}` → `['', 'iot', 'scada-asset', 'flows', '{code}']`。
 * 与 `PAGE_CODE_SEGMENT` / `CHANGE_ID_SEGMENT` 同号是巧合而不是可以共用常量：
 * 三条路径的前缀层数一样，但**含义**不同，将来任何一条加一层就会静默取错段。
 */
const FLOW_CODE_SEGMENT = 4

/**
 * `GET /apis/{code}` 里接口标识的段号（索引 4）。
 *
 * `/iot/scada-asset/apis/{code}` → `['', 'iot', 'scada-asset', 'apis', '{code}']`。
 * 四个常量同号是四条路径前层数一样的结果，**不能合并**：含义不同，
 * 任何一条加一层就会静默取到字面量（`'apis'`）而不是标识。
 */
const API_CODE_SEGMENT = 4

/**
 * 请求路径的某一段，已百分号解码；解不开保留原文。
 *
 * 段号是**去掉 routeKey 后**的（`/iot/scada-asset/pages/home_overview` → 段 2 是
 * `home_overview`）。用 `pathname` 而不是 Elysia 的 `params`（见文件头）。
 */
function segmentOf(request: Request, index: number): string {
  const segment = new URL(request.url).pathname.split('/')[index] ?? ''
  try {
    return decodeURIComponent(segment)
  } catch {
    // 解不开（`%ZZ` / 截断 UTF-8）交给 `PAGE_CODE_PATTERN` 判 400，
    // 与 Ktor「路由命中、处理器里报标识非法」同一个次序。
    return segment
  }
}

/**
 * `/iot/scada-asset` 的 Controller。
 *
 * 与 `PostController` / `AreaController` 同一个形态（`@Single(ApiController)` +
 * `@inject` 三个服务 + 构造期建 `routeApp`），所以宿主的组合根只需要
 * `root.di.useService(ScadaAssetController).routeApp`，不再
 * `new ScadaPageService(new ScadaPageRepository(options.db))`。
 *
 * 后者不只是「写法丑」：`options.db` 是 `platform-db` 的 TypeORM 连接，而两个仓库
 * 现在要的是 ts-grm 的 `Db`，类型上直接报
 *
 * ```
 * error TS2345: Argument of type 'DbConnection' is not assignable to parameter
 *   of type 'ScadaAssetDbConnection'. Property 'queries' is missing …
 * ```
 */
@Single(ApiController)
export class ScadaAssetController extends ApiController {
  /** 与 Kotlin `IotScadaAssetController.routeKey` 逐字一致。 */
  readonly routeKey = ROUTE_KEY

  /**
   * 已注册但未实现的端点。
   *
   * 从 `ApiController` 的抽象成员落实成字段：适配器会把它们并进路由表，匿名请求
   * 得到 401、带令牌得到 `NOT_HANDLED` → 404（见 {@link SCADA_PAGE_RESERVED}）。
   */
  override readonly reserved: readonly RouteSpec[] = SCADA_PAGE_RESERVED

  /**
   * 四十三条已实现端点的路由树（发布页读侧三条 + 写侧两条、运行态三条、
   * 资产库状态/删除/画面保存/回收站/单条保存/恢复六条、变更历史两条、
   * 图元读侧四条、图元写侧三条、图元打包三条、接口两条、流程三条、点表六条、
   * 工程包三条、节点求值两条、画面动作一条）。
   *
   * **必须在构造函数里赋值**：TS 的求值顺序是 `super()` → 字段初始化器 →
   * 参数属性赋值，字段初始化器阶段 `this.pages` / `this.runtime` / `this.assets`
   * 还是 `undefined`（`studio/AGENTS.md` 的「Controller 写法」第 2 条）。
   */
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(ScadaPageService) private readonly pages: ScadaPageService,
    @inject(ScadaRuntimeService) private readonly runtime: ScadaRuntimeService,
    @inject(ScadaAssetService) private readonly assets: ScadaAssetService,
    @inject(ScadaPreviewService) private readonly previews: ScadaPreviewService,
    @inject(ScadaActionService) private readonly actions: ScadaActionService,
    @inject(ScadaFlowService) private readonly flows: ScadaFlowService,
  ) {
    super()
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(
      this.routeKey,
      (app) =>
        app
          .get('/pages/resolve', ({ request, context }) => {
            requirePrincipalOf(context)
            // 缺参在 JVM 上是**业务 400**（Kotlin 的 `?: orEmpty()` 之后由
            // `resolve` 的长度校验抛出），不是 Ktor 的 500。`orEmpty()` 的等价物
            // 就是 `?? ''`，空串再被判成「1 到 160 个字符」。
            return this.pages.resolve(context, searchParamOf(request, 'screen') ?? '')
          }, { detail: assetDetailOf('解析入口画面') })
          .get('/pages/:code', ({ request, context }) => {
            requirePrincipalOf(context)
            return this.pages.read(context, segmentOf(request, PAGE_CODE_SEGMENT))
          }, { detail: assetDetailOf('读取画面发布快照') })
          .get('/pages/:code/history', ({ request, context }) => {
            requirePrincipalOf(context)
            return this.pages.history(context, segmentOf(request, PAGE_CODE_SEGMENT))
          }, { detail: assetDetailOf('查询画面发布历史') })
          // 发布：把「入口图纸 + 它引用的图元/位号」冻结成一份不可变快照。
          //
          // 三个字段之外还有两条修订号，**都不是**防重复提交：
          // `expectedStateRevision` 挡「资产库被人改了」（有人刚改了位号量程，
          // 你发布的页面就不该按旧量程画）；`expectedRevision` 挡「这个页面被人
          // 发过新版」。两者冲突时同一句 409「内容或发布版本已变化，请刷新后重试」。
          //
          // 处理器只做形状解析；七步语义（含与图纸保存共用的聚合锁）在
          // `ScadaPageService.publish()`。
          .post('/pages', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.pages.publish(context, pagePublishOf(body))
          }, { detail: assetDetailOf('发布画面') })
          // 回滚：**不是**删版本，而是拿旧 payload 再发一版（`revision + 1`）。
          // 追溯链因此始终单向递增，「回到第 N 版」本身也成了一次发布。
          //
          // `:code` 的段号与 `/pages/:code` 相同（都是第 4 段）：路径只多一层尾部
          // `/rollback`，标识的位置没变。写成 5 会取到字面量 `'rollback'`，
          // 症状是每条回滚请求都 400「页面标识非法」。
          .post('/pages/:code/rollback', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.pages.rollback(context, segmentOf(request, PAGE_CODE_SEGMENT), pageRollbackOf(body))
          }, { detail: assetDetailOf('回滚画面到上一版') })
          // 运行态视图：画布登录后轮询这一条（实测首页 7 次）。
          // 只要求租户上下文、**不要求工程权限** —— 普通账号要能在画布上看到读数。
          .get('/runtime', ({ context }) => {
            requirePrincipalOf(context)
            return this.runtime.view(context)
          }, { detail: assetDetailOf('读取运行态视图') })
          // 画面整批保存：画布的**唯一**画面写入口。
          //
          // `scada-host` 的每次「保存」都走这里（`writeViews → saveDrawings`），
          // 把「当前全部画面 + 布局」整份交上来 —— 所以它是**整批替换**：交上来的
          // 写入/改写，没交上来的归档。逐张保存的端点不存在，也不该存在
          // （「这张删了那张没删」这种中间态会让 `layout.start` 指向一个已归档的画面）。
          //
          // 三个字段全部必填，形状判据见 `drawingSaveOf()`。`expectedRevision` 是
          // **聚合**修订：拿旧修订提交会被 409「请保留草稿并重新加载」挡在写之前，
          // 而不会把别人的改动覆盖掉。
          .put('/drawings', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.saveDrawings(context, drawingSaveOf(body))
          }, { detail: assetDetailOf('保存画面整批资源') })
          // 资产库状态：画布打开工程、以及每次删除之后重绘目录树都读它。
          // 同样只要求租户上下文（图元目录对普通查看者可见，否则画面画不出来）。
          .get('/state', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.state(context)
          }, { detail: assetDetailOf('读取资产库状态') })
          // 删除资产（归档）：画布工程树的「删除」。
          //
          // 三条与 Kotlin 的对应都在**处理器里**而不是 service 里：
          // `call.receive<ScadaResourceDelete>()` 是**严格 JSON 通道**
          // （`Content-Type` 必须是 `application/json`、空体/`null`/非对象一律 400
          // `请求体缺失、格式错误或 Content-Type 不受支持`），而 `id` 走
          // `legacyBodyId()` —— 19 位雪花号过 `number` 会丢精度，它对非安全整数
          // 直接给 400 `请求参数 id 格式错误`，比「静默查错行」好。
          .post('/delete-resource', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.deleteResource(context, deleteInputOf(body))
          }, { detail: assetDetailOf('删除资产') })
          // 运行配置提交：采集周期 / 历史开关 / 保留天数。
          //
          // 与删除同一条严格 JSON 通道（`call.receive<ScadaRuntimeConfiguration>()`），
          // 但数字走 `legacyBodyLong()` / `legacyBodyInt()` 而不是 `typeof === 'number'`：
          // Jackson 对 `Long` / `Int` 收 `"1000"` 这种字符串、对浮点**截断**
          // （`1000.9` → `1000`），构造一条「TS 拒绝、JVM 通过」的差异只会让同一个
          // 前端表单在两端表现不同。两个助手的边界（int32 / int64）与 Jackson 一致。
          .put('/runtime', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.runtime.configure(context, runtimeConfigurationOf(body))
          }, { detail: assetDetailOf('保存运行配置') })
          // 位号采样历史：画布上「看这条曲线」。
          //
          // 五个查询参数**全部必填**（Kotlin 五行 `by call.queryParameters`），
          // 缺一个就是 400 `请求参数 <name> 不能为空`。
          //
          // 三个必填参数各走各的解析器，**不能统一**：
          //
          // | 参数 | Kotlin 声明 | 这里 | `?assetId=abc` 的结局 |
          // | --- | --- | --- | --- |
          // | `assetId` | `String` | `requiredTextOf()` | 收下 → service 400 `变量标识无效` |
          // | `from` / `to` | `Long` | `requiredLongOf()`（int64） | 400 `请求参数 from 格式错误` |
          // | `pageNo` / `pageSize` | `Int` | `requiredIntOf()`（int32） | 400 同上 |
          //
          // 把 `assetId` 也塞进 `convertToInt64()` 会让 `?assetId=abc` 从
          // 「变量标识无效」变成「请求参数 assetId 格式错误」—— 而前端按这两句给
          // 不同提示（前者指向「目录过期」，后者指向「URL 拼错了」）。
          //
          // 时间戳那两个 `Long` 才要 int64：毫秒时间戳（1.7e12）早就越过 int32，
          // 按 `Int` 判会把每一条合法历史请求变成 400。
          //
          // 范围判据（31 天窗口、页码与每页上下界）**不在这里**：它在 service 里，
          // 与「`assetId` 是不是 int64」「这个位号属不属于本租户」共用同一个 400
          // 文案，分成两处会让同一句错误有两种来源。
          .get('/history', ({ request, context }) => {
            requirePrincipalOf(context)
            const query = new URL(request.url).searchParams
            return this.runtime.history(
              context,
              requiredTextOf(query, 'assetId'),
              requiredLongOf(query, 'from'),
              requiredLongOf(query, 'to'),
              requiredIntOf(query, 'pageNo'),
              requiredIntOf(query, 'pageSize'),
            )
          }, { detail: assetDetailOf('查询位号采样历史') })
          // 回收站分页：工程树的「最近删除」。
          //
          // 三个查询参数都是**必填**（Kotlin `val kind: String by call.queryParameters`
          // 等三行非空委托）：缺一个就是 400 `请求参数 <name> 不能为空`，不是
          // 「给个默认值」。`pageNo` / `pageSize` 走 `convertToInt32()` —— 与
          // `legacyOptionalInt()` 同一个范围判据，但缺键时报「不能为空」而不是
          // 兜默认值（CRUD 的 `page` 才兜 1 / 10，这条端点不兜）。
          .get('/archived', ({ request, context }) => {
            requirePrincipalOf(context)
            const query = new URL(request.url).searchParams
            return this.assets.archived(
              context,
              requiredTextOf(query, 'kind'),
              requiredIntOf(query, 'pageNo'),
              requiredIntOf(query, 'pageSize'),
            )
          }, { detail: assetDetailOf('分页查询回收站资产') })
          // 资产变更历史：画布右侧的「历史」面板。
          //
          // `assetId` 是**可选**的（Kotlin `val assetId: String? by
          // call.request.queryParameters`）：缺键就是「整个租户」。这里不能用
          // `requiredTextOf()` —— 那会把「不带 assetId 看全租户」判成 400。
          // `pageNo` / `pageSize` 与 `/archived` 同一处置（缺键报「不能为空」）。
          .get('/changes', ({ request, context }) => {
            requirePrincipalOf(context)
            const query = new URL(request.url).searchParams
            return this.assets.changes(
              context,
              false,
              optionalTextOf(query, 'assetId'),
              requiredIntOf(query, 'pageNo'),
              requiredIntOf(query, 'pageSize'),
            )
          }, { detail: assetDetailOf('分页查询资产变更历史') })
          // 某一版历史的内容快照。
          //
          // `assetId` 在这里是**必填**（Kotlin `val assetId: String by
          // call.queryParameters`），而 `changeId` 来自路径段。两个都要带，
          // 只按 `changeId` 取会让跨租户的人拿到别人资产的原文。
          .get('/changes/:changeId', ({ request, context }) => {
            requirePrincipalOf(context)
            const query = new URL(request.url).searchParams
            return this.assets.version(
              context,
              false,
              requiredTextOf(query, 'assetId'),
              segmentOf(request, CHANGE_ID_SEGMENT),
            )
          }, { detail: assetDetailOf('读取资产变更快照') })
          // 全局图元目录：图元库（`scada-symbols`）打开时先读它。
          //
          // 权限文案是「需要图元**查看**权限」（Kotlin `authorizeSymbolRead()`），
          // 与下面三条的「需要图元菜单权限」**不同** —— 两者判据（三个等价码）相同，
          // 只有文案不同，而前端按文案给提示。不要顺手统一。
          //
          // 不要租户上下文：图元是跨租户共用的全局目录，`GET /state` 已经含这一份，
          // 但那条端点要求租户 —— 图元库在「还没选租户」时也要能单独打开。
          .get('/symbols', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.symbols(context)
          }, { detail: assetDetailOf('读取全局图元目录') })
          // 图元回收站：工程树的「全局图元 → 最近删除」。
          //
          // 与 `/archived` 走**同一条** service（`kind` 固定成 `SYMBOL`），但路径不同
          // 且**没有** `kind` 参数 —— Kotlin 是 `store.archived("SYMBOL", pageNo, pageSize)`
          // 直接传字面量。所以这里只需两个 `Int`，用 `requiredIntOf()` 保证缺键报
          // 「不能为空」而不是兜默认值。
          .get('/symbols/archived', ({ request, context }) => {
            requirePrincipalOf(context)
            const query = new URL(request.url).searchParams
            return this.assets.archived(
              context,
              'SYMBOL',
              requiredIntOf(query, 'pageNo'),
              requiredIntOf(query, 'pageSize'),
            )
          }, { detail: assetDetailOf('分页查询图元回收站') })
          // 图元变更历史。与 `/changes` 同一条 service，`symbolsOnly = true`：
          // 那一支**不按租户过滤**（图元是跨租户共用的全局目录），权限换成图元菜单权限。
          //
          // `assetId` 仍是**可选**的（Kotlin `val assetId: String? by …`）：缺键就是
          // 全部图元的历史。
          .get('/symbols/changes', ({ request, context }) => {
            requirePrincipalOf(context)
            const query = new URL(request.url).searchParams
            return this.assets.changes(
              context,
              true,
              optionalTextOf(query, 'assetId'),
              requiredIntOf(query, 'pageNo'),
              requiredIntOf(query, 'pageSize'),
            )
          }, { detail: assetDetailOf('分页查询图元变更历史') })
          // 图元某一版的内容快照。`assetId` 在这里是必填 query（同 `/changes/:changeId`）。
          //
          // 段号是 **5** 不是 4：路径多了一层 `symbols`（见 `SYMBOL_CHANGE_ID_SEGMENT`）。
          .get('/symbols/changes/:changeId', ({ request, context }) => {
            requirePrincipalOf(context)
            const query = new URL(request.url).searchParams
            return this.assets.version(
              context,
              true,
              requiredTextOf(query, 'assetId'),
              segmentOf(request, SYMBOL_CHANGE_ID_SEGMENT),
            )
          }, { detail: assetDetailOf('读取图元变更快照') })
          // 图元保存（新建与改写共用，`id` 缺省即新建）。
          //
          // 走与 `/delete-resource` 同一条**严格 JSON 通道**，但 `content` 是唯一
          // 一个不经过 `legacyBody*` 助手的字段：Kotlin 那边它是
          // `Map<String, Any?>`，Jackson 只要「是个对象」就收（数组与标量一律
          // `ContentTransformationException`）。这里判「非空且不是数组的 object」。
          .put('/symbols', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.saveSymbol(context, saveInputOf(body))
          }, { detail: assetDetailOf('保存图元') })
          // 图元归档与恢复。二者都**不要租户上下文**（图元是全局目录），
          // 所以处理器里没有任何 `tenant` 相关的东西 —— 那条判定在 service 的
          // `authorizeSymbolAccess()` 里，缺租户是允许的。
          .post('/symbols/delete', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.deleteSymbol(context, deleteInputOf(body))
          }, { detail: assetDetailOf('归档图元') })
          .post('/symbols/restore', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.restoreSymbol(context, restoreInputOf(body))
          }, { detail: assetDetailOf('恢复图元') })
          // 单条资产保存（八种 kind 共用一条入口；画面走 `PUT /drawings` 的整批替换）。
          //
          // 请求体与 `PUT /symbols` **同一套解析**（{@link saveInputOf}）：Kotlin 那两条
          // 端点在控制器里各收一个 `ScadaResourceSave`，形状本来就相同 —— 差别全在
          // service 里（图元支的权限、锁与返回形状）。共用解析器是刻意的：两份会让
          // 「`id` 缺键 = 新建」这条判据有两次实现。
          //
          // 不在这里校验 `kind`：`SCREEN` 与未知 kind 由 `validateResourceContent()`
          // 的兜底句拒掉（`该端点只管理画面、变量…`），而那属于协议层而不是形状层。
          .put('/resource', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.saveResource(context, saveInputOf(body))
          }, { detail: assetDetailOf('保存单条资产') })
          // 恢复一条归档的资产（回收站的「恢复」按钮）。
          //
          // 请求体与 `POST /symbols/restore` **同一个解析器**（{@link restoreInputOf}）：
          // Kotlin 那两条端点收的是同一个 `ScadaResourceRestore`。差别全在 service 里
          // （权限、锁、八种 kind 的内容校验、`layout` 补写）。
          //
          // 这一条的**返回形状与图元那条不同**（整份状态 vs 裸图元数组）：图元是全局
          // 目录，回租户状态会让「刚恢复的图元」看起来像某人的资产；而这里回整份
          // 租户状态是必需的 —— 恢复画面会连带改 `layout`（`views` / `navigation`），
          // 调用方（`scada-host` 的资产库、`scada-ui` 的画面树）靠这一份状态刷新目录树。
          .post('/restore-resource', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.restoreResource(context, restoreInputOf(body))
          }, { detail: assetDetailOf('恢复归档资产') })
          // 工程包：整库的导出 / 导入预览 / 导入，以及图元目录的同名三条。
          //
          // 六个端点共用两个解析器：{@link bundleOf} 判请求体，{@link overwriteOf}
          // 判查询参数。`symbolsOnly` 由路径决定（`/symbols/bundle*` 那三条为真），
          // 于是「图元包只装图元、不带布局」这条判据在 service 里只写一次。
          //
          // ## 为什么 `GET` 也要 `requirePrincipalOf()`
          //
          // 六条都要主体。`/bundle` 这一条在 Kotlin 那边是 `authorize()`（要租户），
          // `/symbols/bundle` 是 `authorizeSymbolWrite()`（图元菜单权限）——
          // 两条都不可能匿名，所以适配器的 401 次序与带令牌时的 403 分工不变。
          //
          // ## `overwrite` 的解析为什么是 400 而不是「当 false」
          //
          // Kotlin 是 `val overwrite: Boolean? by call.queryParameters`，
          // 平台的 `QueryValueConverter` 走 `String.toBooleanStrictOrNull()`：
          // 只认 `true` / `false`，其余（`1`、`TRUE`、`yes`）抛
          // `ParameterConversionException` → 400 `请求参数 overwrite 格式错误`。
          // 用 `Boolean(raw)` 兜底会把 `overwrite=0` 读成 `true` —— 那是**静默的错**，
          // 用户的「不覆盖」变成了「全部覆盖现网配置」。
          //
          // `overwrite == true`（而不是 `?: false` 之后的布尔）在 Kotlin 里就是
          // 「缺省 = 不覆盖」。缺省不覆盖是安全默认：一份别人给的包不该无声改掉现网。
          .get('/bundle', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.exportBundle(context, false)
          }, { detail: assetDetailOf('导出工程包') })
          .post('/bundle/preview', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.planBundle(context, bundleOf(body), overwriteOf(request), false)
          }, { detail: assetDetailOf('预览工程包导入计划') })
          .post('/bundle', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.importBundle(context, bundleOf(body), overwriteOf(request), false)
          }, { detail: assetDetailOf('导入工程包') })
          // 图元库打包三条：`GET` 导出、`POST` 导入、`POST /preview` 预览。
          //
          // 顺序与 Kotlin 的 `installEndpoints()` 一致（`GET` 在 `POST` 之前），
          // 而 `POST /bundle` 与 `POST /bundle/preview` **必须**按「长的在前」注册 ——
          // Elysia 的静态段匹配是精确的，但把 `/preview` 放前面会让
          // `POST /symbols/bundle` 那条永远不被命中（`/preview` 不匹配时不会回退）。
          .get('/symbols/bundle', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.exportBundle(context, true)
          }, { detail: assetDetailOf('导出图元包') })
          .post('/symbols/bundle/preview', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.planBundle(context, bundleOf(body), overwriteOf(request), true)
          }, { detail: assetDetailOf('预览图元包导入计划') })
          .post('/symbols/bundle', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.importBundle(context, bundleOf(body), overwriteOf(request), true)
          }, { detail: assetDetailOf('导入图元包') })
          // 接口资产：取一条接口声明的内容 + 补齐九条内置声明。
          //
          // 两条都只要登录 + 租户（Kotlin `authorize()` 的读那一半），**不要求工程
          // 权限**：接口是画面运行态要用的东西（普通查看者打开一张绑了接口的画面就得
          // 能读到它），而 `/default-apis` 是受控的系统初始化 —— 首页第一次打开时
          // 前端就会打它，普通查看者拿不到等于资产库加载不出来。它的「只能新增、
          // 不能覆盖、不能恢复」三条判据在 service 里。
          //
          // `GET` 返回**裸 content**（不是 `{ content }`）：调用方
          // `project-assets/api-polling.ts` 拿到响应就地读 `content.transport` /
          // `content.url`，Kotlin 那句 SQL 也只 `SELECT content`。
          //
          // `{code}` 不在这里校验形状（与 `/flows/:code` 同处置）：不符合标识规则的
          // code 就是「查不到」，回 404 `接口不存在或无权访问` 而不是 400。
          .get('/apis/:code', ({ request, context }) => {
            requirePrincipalOf(context)
            return this.assets.apiContent(context, segmentOf(request, API_CODE_SEGMENT))
          }, { detail: assetDetailOf('读取接口声明内容') })
          .post('/default-apis', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.ensureDefaultApis(context)
          }, { detail: assetDetailOf('补齐内置接口声明') })
          // 节点求值两条：变量/函数试算 + 控制逻辑试算。
          //
          // 两条都**只给工程权限**（service 的 `authorizeWrite`）：试算能读到设备采样
          // 与控制逻辑的中间量，那不是普通查看者该拿的数据。所以这里与 `/runtime`
          // 那一族（登录即可）**不同**，别顺手统一。
          //
          // 请求体走严格 JSON 通道（`receiveJsonBody`）与其余写侧端点同口径：
          // 两条都收一个**结构化草稿**（`resource.content` 是任意 JSON 对象），
          // 宽容通道会把 `null` 请求体读成 `{}` 再在 service 里炸成一句不相干的错误。
          //
          // 为什么它们叫 POST 而不是 PUT：试算**不写任何东西**，但它的入参（一整份
          // 草稿 + 参数表）放不进 URL。Kotlin 也是 `post`，照抄。
          .post('/preview', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.previews.preview(context, previewInputOf(body))
          }, { detail: assetDetailOf('试算变量或函数表达式') })
          .post('/control-preview', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.previews.control(context, controlPreviewInputOf(body))
          }, { detail: assetDetailOf('试算控制逻辑') })
          // 画面运行态动作：画布上「点一下按钮 / 拖一次滑杆」的服务端一侧。
          //
          // 六种 `type` 里**四种能执行**：`SET_VARIABLE` 改内部变量的当前值、
          // `WRITE_INPUT` 先按已保存画面解析再落成前两种、`RUN_FLOW` 与
          // `RUN_SCRIPT` 委托给流程引擎（`ScadaFlowService`，R3.52）。
          // 剩下两种是**显式 400** 并写明缺什么（设备会话 / HTTP 网关）。
          // 半搬一条会让前端在 `WRITE_DEVICE` 上拿到一句「成功」而设备一个字节
          // 都没动 —— 那比 400 难查得多，所以宁可让这两种此刻就红。
          //
          // 请求体走严格 JSON 通道（`receiveJsonBody`）：`type` 是六种字面量之一，
          // 而宽容通道会把 `null` 体读成 `{}` 再在 service 里变成一句「画面动作
          // 类型不受支持」—— 那是「你传了个不认识的 type」的口气，不是「你没传体」。
          //
          // `type` 的**白名单判据不在适配层**：一个不认识的 type 在 Kotlin 上是
          // Jackson 的枚举反序列化失败（→ 请求体形状错误那句），在 TS 上归
          // service 的 `画面动作类型不受支持` —— 两条文案分开写着，因为它们的修法
          // 不同（改 JSON vs 改一个拼错的字面量），而合成一句会让
          // 「`{type:'set_variable'}`（小写）」看起来像请求封装错了。
          .post('/actions', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.actions.execute(context, actionInputOf(body))
          }, { detail: assetDetailOf('执行画面动作') })
          // 流程面板的列表与打开。
          //
          // 两条都只要登录 + 租户（Kotlin `authorize()` 的读那一半），不要求工程权限：
          // 普通查看者也要能打开流程面板，否则「看不了流程」会被误当成「没权限」。
          // 不加聚合锁 —— 列表页是会被反复轮询的一次纯读。
          //
          // `{code}` 不在这里校验形状：Kotlin `flow(code)` 也没有，一个不符合标识
          // 规则的 code 就是「查不到」，回 404 `流程不存在：<code>` 而不是 400。
          // 这与旁边的 `/pages/:code` **不同**（那条用 `PAGE_CODE_PATTERN` 判 400）。
          .get('/flows', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.flows(context)
          }, { detail: assetDetailOf('查询流程列表') })
          .get('/flows/:code', ({ request, context }) => {
            requirePrincipalOf(context)
            return this.assets.flow(context, segmentOf(request, FLOW_CODE_SEGMENT))
          }, { detail: assetDetailOf('读取流程详情') })
          // 流程执行：把已保存的流程在进程内跑一遍。
          //
          // 与上面两条读侧**不同**，这一条要**工程权限**（service 的
          // `requireWriteAccess`）：流程能改内部变量、能跑脚本，普通查看者不该
          // 触发它。所以这里不能顺手统一成「读侧只要租户」。
          //
          // 请求体走严格 JSON 通道：Kotlin 是 `call.receive<ScadaFlowRunInput>()`，
          // 而空体在 JVM 上是 400（`ContentTransformationException`），不是
          // 「当成不带入参」。`{}` 合法（`input` 有默认值 `emptyMap()`），
          // 所以「不带初始变量跑一遍」要发 `{}` 而不是不发体。
          //
          // `input` 必须是对象：它是流程变量表，数组/标量交给 `parseIdentifier()`
          // 会让每个变量引用都报「未知变量」—— 那是「流程内容写错了」的口气，
          // 而真相是「请求体形状不对」。
          .post('/flows/:code/run', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.flows.run(context, segmentOf(request, FLOW_CODE_SEGMENT), flowRunInputOf(body))
          }, { detail: assetDetailOf('执行流程') })
          // 点表导出（变量 / 函数）。两条都是纯读、只要租户，不加聚合锁。
          //
          // 返回 `{ text }` 而不是裸字符串：旧协议的信封只认 JSON 对象，包错一层
          // 前端会拿到 `undefined` 再被 `?? ''` 静默吞成空表 —— 那个错在页面上
          // 看起来是「点表是空的」，比报错难查得多。
          //
          // 同一个路径下的 `POST`（校验）与 `PUT`（保存）在下面：六条端点合起来
          // 才是「导出 → 改 → 预览 → 提交」的完整闭环，服务端**共用同一份**
          // 解析与比较规则（`parseVariableTable()` / `sameVariable()`），所以
          // 「预览说 UNCHANGED、提交却多一版历史」这种错在这里不可能发生。
          .get('/variable-table', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.variableTable(context)
          }, { detail: assetDetailOf('导出变量点表') })
          .get('/function-table', ({ context }) => {
            requirePrincipalOf(context)
            return this.assets.functionTable(context)
          }, { detail: assetDetailOf('导出函数点表') })
          // 点表**校验**（预览）：只回计划，一个字节都不写。
          //
          // 只要登录 + 租户（Kotlin `variableTable()` / `functionTable()` 的
          // `authorize()` 读那一半）：能看导出就该能看预览，否则「先预览再提交」
          // 这件事对普通查看者变成了「盲提交」。
          //
          // 为什么预览与保存分成 `POST` / `PUT` 两条而不是一条带 `dryRun`：这是
          // Kotlin 的原始形状，而前端的「导入预览」对话框与「确认导入」是两个
          // 不同时刻的动作（中间用户可能在别处改了资产）。合成一条会让第二次请求
          // 带着上一次的意图，语义反而更模糊。
          .post('/variable-table', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.variableTablePlan(context, tableInputOf(body))
          }, { detail: assetDetailOf('校验变量点表') })
          .post('/function-table', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.functionTablePlan(context, tableInputOf(body))
          }, { detail: assetDetailOf('校验函数点表') })
          // 点表**保存**：整批替换，整批校验通过才写。
          //
          // `expectedRevision` 是**聚合修订**（不是某个资产的修订）：点表是批量改写，
          // 它要防的是「这期间别人改了别的资产」。所以正文里的版本号与
          // `PUT /runtime` 同一个来源 —— 前端从 `GET /state` 拿到它。
          .put('/variable-table', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.saveVariableTable(context, tableSaveOf(body))
          }, { detail: assetDetailOf('保存变量点表') })
          .put('/function-table', ({ request, context, rawBody }) => {
            requirePrincipalOf(context)
            const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
            return this.assets.saveFunctionTable(context, tableSaveOf(body))
          }, { detail: assetDetailOf('保存函数点表') }),
      SCADA_PAGE_RESERVED,
    )
  }
}

/**
 * `POST /preview` 的请求体 → `ScadaPreviewInput`（Kotlin `ScadaPreviewInput`）。
 *
 * 两个字段的判据逐条对齐 Jackson 对那个数据类的反序列化：
 *
 * | 字段 | Kotlin 类型 | 判据 |
 * | --- | --- | --- |
 * | `resource` | 非空 `ScadaResourceSave` | 必须是对象，且过 {@link saveInputOf} 的同一条道路 |
 * | `arguments` | `List<Any?> = emptyList()` | **可以缺键**（有默认值）；给了就必须是数组 |
 *
 * `arguments` 缺键回 `[]` 是照抄 `= emptyList()`：KotlinModule 会把缺键填成默认值，
 * 不会抛变换异常。写成「缺键 = 形状错误」会让「试算一个变量」（前端只传
 * `{ resource }`）在 TS 上 400 而在 JVM 上 200。
 *
 * 元素的类型判据**不在这里**：那一句「试算参数最多 16 项，仅接受数值、文本或布尔值」
 * 属于 service（Kotlin 也在那里）。在这里拦会让 `arguments: [null]` 得到
 * 「请求体格式错误」—— 而用户该看到的是「只接受数值、文本或布尔值」。
 */
function previewInputOf(body: Readonly<Record<string, unknown>>): ScadaPreviewInput {
  const resource = body.resource
  if (resource === null || resource === undefined || typeof resource !== 'object' || Array.isArray(resource)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const args = body.arguments
  if (args !== null && args !== undefined && !Array.isArray(args)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return {
    resource: saveInputOf(resource as Readonly<Record<string, unknown>>),
    arguments: (args ?? []) as readonly unknown[],
  }
}

/**
 * `POST /control-preview` 的请求体 → `ScadaControlPreviewInput`。
 *
 * 五个字段，**只有后两个可缺**：
 *
 * | 字段 | Kotlin 类型 | 判据 |
 * | --- | --- | --- |
 * | `assetId` | 非空 `String` | 走 {@link bodyIdOf}（字符串原样；数字必须是安全整数） |
 * | `expectedRevision` | 非空 `String` | `legacyBodyText()`（与 `PUT /resource` 同一个助手） |
 * | `mode` | 非空 `String` | `legacyBodyText()`；**值**的判据在 service（`fbd` / `sfc`） |
 * | `state` | `Map<String, Any?>?` | 缺键或 `null` 都给 `null`；给了必须是对象 |
 * | `singleStep` | `Boolean = false` | 缺键 → `false`；非法值（`"yes"`）→ 形状错误 |
 *
 * `assetId` 用 `bodyIdOf()` 而不是 `legacyBodyText()` 的理由与 `POST /delete-resource`
 * 那条一样：19 位雪花号以**数字**形态出现时，`JSON.parse` 在读取那一刻就已经把它
 * 舍成另一个号（`…832` → `…000`），放行等于去试算另一条控制逻辑。宁可 400。
 *
 * `mode` 的**值**不在这里判：`"FBD"` 与 `"bad"` 在 service 里得到同一句
 * 「请选择功能块图或顺序功能图」，而它们在这里被拦成「请求体格式错误」会让
 * 「图类型没选对」看起来像「请求封装错了」。
 *
 * `state` 收 `null`（不是形状错误）：Kotlin 的 `state: Map<String, Any?>? = null`
 * 显式可空，前端「从头跑一次 SFC」就是传 `null`。这一条与
 * `PUT /runtime` 那五个非空字段的处置**相反**，别顺手统一。
 */
function controlPreviewInputOf(
  body: Readonly<Record<string, unknown>>,
): ScadaControlPreviewInput {
  const assetId = bodyIdOf(body.assetId)
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  const mode = legacyBodyText(body, 'mode')
  if (
    assetId === null
    || expectedRevision === null || expectedRevision === undefined
    || mode === null || mode === undefined
  ) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const state = body.state
  if (state !== null && state !== undefined && (typeof state !== 'object' || Array.isArray(state))) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  // `singleStep` 走 `legacyBodyBool()`：它照抄 Jackson 的 `Boolean` 反序列化
  // （`"true"` / `1` 都收、`"yes"` 拒）。缺键是 `undefined` → 默认 `false`
  // （Kotlin 的 `= false`）；显式 `null` 也当 `false` —— 那一支在 JVM 上会抛
  // 变换异常（`Boolean` 是非空类型），但没有任何前端会发 `null`，而给它 400
  // 会让「不传就是一整步」这件小事多一条错误路径。
  const singleStep = legacyBodyBool(body, 'singleStep')
  return {
    assetId,
    expectedRevision,
    mode,
    state: (state ?? null) as Record<string, unknown> | null,
    singleStep: singleStep === true,
  }
}

/**
 * `POST /flows/{code}/run` 的请求体 → 流程变量表（Kotlin `ScadaFlowRunInput`）。
 *
 * | 字段 | Kotlin 类型 | 判据 |
 * | --- | --- | --- |
 * | `input` | `Map<String, Any?> = emptyMap()` | 缺键 / `null` → `{}`；非对象（数组、标量）→ 形状错误 |
 *
 * 返回的是**扁平的那一层**而不是 `{ input }`：`this.flows.run(context, code, vars)`
 * 的第三参就是变量表本身（Kotlin `flows.run(code, input.input)` 也是多解一层再传）。
 *
 * 缺键回 `{}` 是照抄 `= emptyMap()`：KotlinModule 对缺键填默认值，不抛变换异常。
 * 写成「缺键 = 形状错误」会让「跑一个只有 `INJECT` 节点的流程」（前端发 `{}`）
 * 在 TS 上 400 而在 JVM 上 200。
 *
 * 显式 `null` 也回 `{}`：Kotlin 那侧 `Map` 是非空类型，`null` 会抛变换异常 ——
 * 但没有任何前端会发 `null`，而给它 400 会让「不带入参」这件小事多一条错误路径。
 * 这与 `controlPreviewInputOf()` 对 `state` 的处置同一口径（那边也是 `null` 放行）。
 */
function flowRunInputOf(body: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const input = body.input
  if (input === null || input === undefined) {
    return {}
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return input as Readonly<Record<string, unknown>>
}

/**
 * `POST /actions` 的请求体 → `ScadaRuntimeActionInput`（Kotlin `ScadaRuntimeActionInput`）。
 *
 * | 字段 | Kotlin 类型 | 判据 |
 * | --- | --- | --- |
 * | `type` | 非空 `ScadaRuntimeActionType`（六值枚举） | 缺键 / `null` / 容器 / **六个字面量之外** → 形状错误 |
 * | `target`、`apiKey`、`flowKey`、`scriptCode`、`screenCode`、`shapeId` | `String? = null` | 走 `legacyBodyText()`，缺键与 `null` **都归成 `null`**（Kotlin 的默认值让两者等价） |
 * | `value` | `Any? = null` | 原样；缺键归一成 `null`（见下） |
 * | `security` | `ScadaSecurityRequest? = null` | 缺键 / `null` → `null`；非对象 → 形状错误；三个子字段**非空** `String` |
 *
 * ## 为什么 `type` 的六个字面量在**这一层**判
 *
 * Kotlin 上 `type` 是 `enum class` 属性，Jackson 反序列化一个不在枚举里的字符串
 * （`"set_variable"` 小写、`"WRITE_INPUTS"` 多一个字母）抛的是
 * `ContentTransformationException`，经 `PlatformWeb.kt` 落到那句
 * `请求体缺失、格式错误或 Content-Type 不受支持`。就在这一层照抄：绕过适配层的
 * `ScadaActionService.execute()` 仍有一条 `画面动作类型不受支持` 的兜底（TS 的
 * `type` 是闭集联合，那条分支只在测试里直接构造入参时可达），但**走 HTTP 的
 * 未知 type 得到的是 Kotlin 那一句**。
 *
 * 两者分开报的理由：形状错误说「你的 JSON 与这个数据类的形状对不上」（改请求），
 * `画面动作类型不受支持` 说「服务端不认识这个动作」（改服务端）。合成一句会让
 * 「少传了一个字段」与「多传了一个动作」看起来是同一件事。
 *
 * ## 为什么 `value` 缺键要归一成 `null`
 *
 * Kotlin 的 `val value: Any? = null` 是有默认值的可空属性：缺键拿到的是 `null`，
 * 显式 `null` 也是 `null`。TS 里 `body.value` 缺键是 **`undefined`**，而
 * `undefined` 在 `{ ...existing.content, value }` 之后会被 `JSON.stringify`
 * **整个键丢掉** —— 库里的变量于是「没有 value 这一列」，而不是「value 是 null」。
 * 那在 `validateVariableContent()` 上是两种不同的错，前端看到的提示也不同。
 *
 * `??` 而不是 `typeof === 'undefined' ? null : value`：`0` / `false` / `''` 都是
 * 合法值，`??` 只吞 `null` 与 `undefined` 两个。
 *
 * ## 为什么 `security` 的三个子字段在这里判非空
 *
 * `ScadaSecurityRequest` 的三个属性都是**非空** `String`：Jackson 对缺键或显式
 * `null` 抛变换异常 → 同一句形状错误。放行到 service 只会得到
 * `交互输入缺少匹配的 POINT/write 安全作用域` —— 那是「作用域对不上」的口气，
 * 而「少传了 action」是「请求封装错了」。两种修法不同，所以不合并。
 *
 * 三个值**都不 trim**：Kotlin 那边直接 `security.target != expectedTarget`，
 * 大小写与空格都是判据的一部分（`" POINT"` 就是错的作用域）。
 */
function actionInputOf(body: Readonly<Record<string, unknown>>): ScadaRuntimeActionInput {
  const type = legacyBodyText(body, 'type')
  if (type === null || type === undefined || !ACTION_TYPES.has(type)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const security = body.security
  return {
    type: type as ScadaRuntimeActionType,
    // 六个 `String?` 字段的缺键与显式 `null` **在本层就归一**成 `null`：
    // Kotlin 的 `= null` 默认值让两者在 JVM 上等价，而 TS 的 `undefined` 会
    // 在对象展开 / `JSON.stringify` 时被当成「没有这个键」再变出第三种状态。
    target: legacyBodyText(body, 'target') ?? null,
    apiKey: legacyBodyText(body, 'apiKey') ?? null,
    value: body.value ?? null,
    flowKey: legacyBodyText(body, 'flowKey') ?? null,
    scriptCode: legacyBodyText(body, 'scriptCode') ?? null,
    screenCode: legacyBodyText(body, 'screenCode') ?? null,
    shapeId: legacyBodyText(body, 'shapeId') ?? null,
    security: security === null || security === undefined ? null : securityRequestOf(security),
  }
}

/** {@link actionInputOf} 的 `security` 那一半：三个非空字符串，一个都不能省。 */
function securityRequestOf(raw: unknown): ScadaSecurityRequest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const record = raw as Readonly<Record<string, unknown>>
  const scope = legacyBodyText(record, 'scope')
  const action = legacyBodyText(record, 'action')
  const target = legacyBodyText(record, 'target')
  if (
    scope === null || scope === undefined
    || action === null || action === undefined
    || target === null || target === undefined
  ) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return { scope, action, target }
}

/**
 * `POST /variable-table` 与 `POST /function-table` 的请求体 → `ScadaTableInput`。
 *
 * 两个字段的判据与 Kotlin 的 `ScadaTableInput` 一一对应：
 *
 * | 字段 | Kotlin | 这里 |
 * | --- | --- | --- |
 * | `text` | 非空 `String`（缺键抛 `ContentTransformationException`） | 缺键 / `null` / 容器 → 同一句形状错误；**空串放行**（由 service 判「点表内容为空」） |
 * | `deleteMissing` | `Boolean = false`（有默认值，缺键合法） | 缺键 → `false`；给了非法值（`"yes"`、`1.5`）→ 形状错误 |
 *
 * `text` 空串**放行**是刻意的：Kotlin 那边 `""` 是合法的 `String`，回的是
 * 「点表内容为空」（`tableLines()` 的第一条判据）；在这里拦成「请求体格式错误」
 * 会让同一个前端表单在两端得到不同提示。
 *
 * `deleteMissing` 走 `legacyBodyBool()`：它照抄 Jackson 的 `Boolean` 反序列化
 * （`"true"` / `1` 都收、`"yes"` 拒），而 Avue 的开关在某些表单里真的会发 `"true"`。
 */
function tableInputOf(body: Readonly<Record<string, unknown>>): ScadaTableInput {
  const text = legacyBodyText(body, 'text')
  if (text === null || text === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const deleteMissing = legacyBodyBool(body, 'deleteMissing')
  // `undefined` = 缺键 → 默认 `false`；`null` = 显式传了 `null` → 与缺键同（Kotlin 的
  // `?: false` 默认值只对缺键生效，`null` 因为属性是非空 `Boolean` 会抛变换异常；
  // 两边的差别只在「显式 null」，而那个形状没有任何前端会发）。
  return { text, deleteMissing: deleteMissing === true }
}

/**
 * `PUT /variable-table` 与 `PUT /function-table` 的请求体 → `ScadaTableSave`。
 *
 * 比 `tableInputOf()` 多一个 `expectedRevision`（Kotlin 的 `String`，走
 * `legacyBodyText()` —— 它对数字转文本，与 Jackson 同口径）。
 *
 * 三个字段的次序与 `saveInputOf()` 一致：先 `expectedRevision`（乐观锁的对照面），
 * 再 `text` —— 报错文案相同，但代码读起来是「先看版本、再看内容」。
 */
function tableSaveOf(body: Readonly<Record<string, unknown>>): ScadaTableSave {
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  if (expectedRevision === null || expectedRevision === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return { expectedRevision, ...tableInputOf(body) }
}

/**
 * 查询参数，重复键取最后一个。
 *
 * `screen` 在 Kotlin 侧是 `call.queryParameters["screen"]`，Ktor 对重复键取
 * **第一个**；这里取第一个也是为了逐字对齐（`URLSearchParams.get()` 就是第一个）。
 */
function searchParamOf(request: Request, name: string): string | null {
  return new URL(request.url).searchParams.get(name)
}

/**
 * `POST /delete-resource` 的请求体 → `ScadaResourceDelete`。
 *
 * `id` 走 {@link bodyIdOf}（Kotlin 的 `id: String` + `JSON.parse` 的精度陷阱）：
 *
 * - 字符串**原样**透出：Kotlin 那边 `id` 是 `String`，`"abc"` 就是「查不到这一行」，
 *   由服务给 404 `资产不存在`；这里也照抄，不提前拦成「请求参数 id 格式错误」；
 * - 数字**必须**是安全整数 —— `{"id": 2120395162380152832}` 经 `JSON.parse`
 *   已经是 `2120395162380152000`，放行等于去删另一行（这是全仓唯一一处
 *   与 Jackson **有意**不一致的地方，台账已记账）；
 * - 缺键或 `null` 回 `null`，这里给 400（Kotlin 的 `ScadaResourceDelete.id` 是
 *   非空 `String`，Jackson 对缺键抛 `ContentTransformationException` →
 *   同一句「请求体缺失、格式错误或 Content-Type 不受支持」）。
 *
 * `expectedRevision` 只收字符串：Kotlin 侧它是 `String`，而 Jackson 的
 * `String` 反序列化收数字（`3` → `"3"`）—— 本仓的 `legacyBodyText()` 做的就是
 * 这件事，但它对「容器」抛的文案是 `请求体缺失…`，与缺键同一句，所以直接用它。
 */
function deleteInputOf(body: Readonly<Record<string, unknown>>): ScadaResourceDelete {
  const id = bodyIdOf(body.id)
  if (id === null) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  if (expectedRevision === null || expectedRevision === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return { id, expectedRevision }
}

/**
 * 三个写侧端点共用的 `id` 读取：**字符串原样透出**，数字走 `legacyBodyId()`。
 *
 * 与 `legacyBodyId()` 的分叉只在一处，但那一处必须分：
 *
 * | 输入 | Kotlin（`id: String` / `String?`） | 这里 |
 * | --- | --- | --- |
 * | `"681511170000000601"` | 原样用 | 原样用 |
 * | `"+681511170000000601"` | 原样用：`save` / `delete` 在**字符串**上比 id，所以查不到；`restore` 先 `toLongOrNull()` 再查，所以能查到 | 同（两边的分叉都发生在服务里，不在这里） |
 * | `"abc"` | 原样用 → 找不到那一行（`restore` 上则是 `资产标识无效`） | 同 |
 * | `true` / `{}` / `[]` | Jackson 读 `String` 抛变换异常 → 形状错误 | 形状错误 |
 * | `2120395162380152832`（数字） | Jackson 按字面量转成字符串（**精确**） | `JSON.parse` 已经舍入，`legacyBodyId()` 判不安全整数 → 400 |
 *
 * 最后一行是唯一的不一致，而且是**有意**的：`JSON.parse` 在读取那一刻就把 19 位
 * 雪花号改掉了（`…832` → `…000`），放行等于「改写/删除另一行」。宁可 400。
 * 字符串形态没有这个问题，所以照抄 Kotlin 的字符串语义 —— 把 `"abc"` 拦成
 * `请求参数 id 格式错误` 会让「id 里有个字母」看起来像参数格式问题，而它其实是
 * 「没有这一行」（或者，在 `restore` 上，是那句 `资产标识无效`）。
 */
function bodyIdOf(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number') {
    return legacyBodyId(value)
  }
  // 布尔 / 对象 / 数组：Jackson 把它们读成 `String` 会抛变换异常 → 同一句形状错误。
  // 走 `legacyBodyId()` 的话会得到「请求参数 id 格式错误」，那是查询参数的口气。
  throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
}

/**
 * `PUT /symbols` 的请求体 → `ScadaResourceSave`。
 *
 * 六个字段里 `id` **可缺省**（`null`/缺键 = 新建），另五个必填。必填的判定与
 * `/delete-resource` 同口径：缺键或 `null` 一律 `请求体缺失、格式错误或 Content-Type 不受支持`
 * —— Kotlin 的 `ScadaResourceSave` 是五个非空属性，Jackson 对缺键抛
 * `ContentTransformationException`，落到那句统一文案。
 *
 * `content` 单独判：它是唯一一个**对象**字段。Jackson 对
 * `Map<String, Any?>` 收空对象 `{}`（后续由 `validateSymbolContent()` 判
 * 「分类、尺寸或部件数量无效」），收数组/字符串/数字则抛变换异常 → 同一句形状错误。
 * 所以这里的判据是「非 `null` 的普通对象」，空对象**放行**：拦它会让
 * `{}` 得到「请求体格式错误」，而 JVM 上给的是「项目图元的分类、尺寸或部件数量无效」。
 *
 * `id` 走 `legacyBodyId()`（19 位雪花号过 `number` 会丢精度，非安全整数直接 400）
 * —— 与 `/delete-resource` 同一个助手、同一个理由。
 */
function saveInputOf(body: Readonly<Record<string, unknown>>): ScadaResourceSave {
  // `undefined`（缺键）与 `null` 都是「这次是新建」；`legacyBodyId()` 恰好就回 `null`。
  const id = bodyIdOf(body.id) ?? undefined
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  const code = legacyBodyText(body, 'code')
  const name = legacyBodyText(body, 'name')
  const kind = legacyBodyText(body, 'kind')
  const content = body.content
  if (
    expectedRevision === null || expectedRevision === undefined
    || code === null || code === undefined
    || name === null || name === undefined
    || kind === null || kind === undefined
    || content === null || content === undefined
    || typeof content !== 'object' || Array.isArray(content)
  ) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  // `id` 用条件展开而不是 `id: undefined`：`exactOptionalPropertyTypes`
  // 打开之后，把 `undefined` 显式赋给 `id?: string` 是一个类型错误 —— 而那个
  // 开关是必要的（见 tsconfig 的注释）。条件展开同时表达「缺省 = 新建」。
  return {
    ...(id === undefined ? {} : { id }),
    expectedRevision,
    code,
    name,
    kind,
    content: content as Record<string, unknown>,
  }
}

/**
 * `POST /symbols/restore` 的请求体 → `ScadaResourceRestore`。
 *
 * 两个字段都必填，`id` 缺键是**形状错误**而不是「恢复全部」：
 * Kotlin 的 `ScadaResourceRestore.id` 是非空 `String`，Jackson 对缺键抛变换异常。
 */
function restoreInputOf(body: Readonly<Record<string, unknown>>): ScadaResourceRestore {
  const id = bodyIdOf(body.id)
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  if (id === null || expectedRevision === null || expectedRevision === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return { id, expectedRevision }
}

/**
 * `POST /pages` 的请求体 → `ScadaPagePublish`（Kotlin `ScadaPagePublish`）。
 *
 * 五个字段全必填、全部走 `legacyBodyText()`（Kotlin 侧五个都是**非空 `String`**）：
 *
 * | 字段 | 缺键 / `null` | 数字 | 容器 |
 * | --- | --- | --- | --- |
 * | `code` / `name` / `screenCode` | 形状错误 | 转成文本（Jackson 的 `String` 收数字） | 形状错误 |
 * | `expectedStateRevision` / `expectedRevision` | 形状错误 | 同上 | 形状错误 |
 *
 * 空串**放行**：`code: ""` 由 service 的 `PAGE_CODE_PATTERN` 报
 * 「页面标识以小写字母开头…」，`name: ""` 由「页面名称应为 1 到 100 个字符」报。
 * 在这里拦成「请求体格式错误」会让同一个前端表单在两端得到不同提示 ——
 * 而「标识写错了」与「请求封装错了」是两张不同的修法。
 */
function pagePublishOf(body: Readonly<Record<string, unknown>>): ScadaPagePublish {
  const code = legacyBodyText(body, 'code')
  const name = legacyBodyText(body, 'name')
  const screenCode = legacyBodyText(body, 'screenCode')
  const expectedStateRevision = legacyBodyText(body, 'expectedStateRevision')
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  if (
    code === null || code === undefined
    || name === null || name === undefined
    || screenCode === null || screenCode === undefined
    || expectedStateRevision === null || expectedStateRevision === undefined
    || expectedRevision === null || expectedRevision === undefined
  ) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return { code, name, screenCode, expectedStateRevision, expectedRevision }
}

/**
 * `POST /pages/{code}/rollback` 的请求体 → `ScadaPageRollback`。
 *
 * 两个字段都必填，都走 `legacyBodyText()`：Kotlin 的 `ScadaPageRollback.revision`
 * 是**非空 `String`**（不是 `Long`），所以 `{"revision": 3}` 在 JVM 上被接受、
 * 值变成 `"3"` —— `legacyBodyText()` 做的正是同一件事。
 *
 * 正整数的判据**不在这一层**：`"3.0"` / `"abc"` / `"0"` 都会一路走到 service 的
 * `positiveRevisionOf()` 才报「发布版本无效」。分两层是刻意的 —— 这一层只回答
 * 「请求封装对不对」，那一层回答「版本号是不是一个能回滚的目标」。
 */
function pageRollbackOf(body: Readonly<Record<string, unknown>>): ScadaPageRollback {
  const revision = legacyBodyText(body, 'revision')
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  if (revision === null || revision === undefined
    || expectedRevision === null || expectedRevision === undefined) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return { revision, expectedRevision }
}

/**
 * `PUT /drawings` 的请求体 → `ScadaDrawingSave`（Kotlin `ScadaDrawingSave`）。
 *
 * 三个字段全部必填，两种**不同**的形状判据：
 *
 * | 字段 | 判据 | 为什么这样判 |
 * | --- | --- | --- |
 * | `expectedRevision` | `legacyBodyText()`，`null`/`undefined` → 形状错误 | `String` 非空属性；`legacyBodyText()` 对数字转文本，与 Jackson 的 `String` 反序列化同口径 |
 * | `views` | `Array.isArray()` | `List<Map<String, Any?>>`；Jackson 收 `[]`，收非数组抛变换异常 |
 * | `layout` | 非 `null` 的普通对象（数组不算） | `Map<String, Any?>`；Jackson 收 `{}`，收数组/字符串/数字抛变换异常 |
 *
 * **元素只判「是不是对象」**，不判里面的 `id` / `name`：Kotlin 的
 * `List<Map<String, Any?>>` 对 `1` / `"x"` / `[1]` 这种元素抛变换异常（→ 形状错误），
 * 对 `{}` 则照收 —— 缺标识由**服务层**的 `view["id"] as? String` 报「画面缺少标识」。
 * 两层分工是刻意的：形状错误指向「你的请求封装错了」，而「缺少标识」指向「这张画面
 * 没填名字」，用户要做的事完全不同。
 *
 * `[]` 与 `{}` 都**放行**：一份空画面集是合法提交（它表示「本租户一张画面都不留」，
 * 被大屏引用的那些会在服务层 409），一份空布局同样合法（新租户第一次保存）。
 */
function drawingSaveOf(body: Readonly<Record<string, unknown>>): ScadaDrawingSave {
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  const views = body.views
  const layout = body.layout
  if (
    expectedRevision === null || expectedRevision === undefined
    || !Array.isArray(views)
    || layout === null || layout === undefined
    || typeof layout !== 'object' || Array.isArray(layout)
  ) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  // 元素必须是对象（`null` 与数组都不算）：这是 `List<Map<String, Any?>>` 的
  // 反序列化判据，不是业务判据。里面的 `id` / `name` 交给服务层（见函数注释）。
  for (const view of views) {
    if (view === null || typeof view !== 'object' || Array.isArray(view)) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
  }
  return {
    expectedRevision,
    views: views as readonly Readonly<Record<string, unknown>>[],
    layout: layout as Record<string, unknown>,
  }
}

/**
 * `POST /bundle` 与 `POST /symbols/bundle`（以及两条 `preview`）的请求体 →
 * `ScadaBundle`。
 *
 * ## 六个字段的判据，逐条对齐 Jackson 的 `ScadaBundle`
 *
 * | 字段 | Kotlin 类型 | 判据 |
 * | --- | --- | --- |
 * | `format` / `revision` | 非空 `String` | `legacyBodyText()`；缺键或 `null` → 形状错误 |
 * | `version` | 非空 `Int` | `legacyBodyInt()`；缺键 → 形状错误（**不**兜 1） |
 * | `exportedAt` | 非空 `Long` | `legacyBodyLong()` → 十进制字符串再 `Number()`（见下） |
 * | `assets` | `List<ScadaBundleAsset>` | 必须是数组；元素必须是对象且四个字段齐全 |
 * | `layout` | `Map<String, Any?>` | 必须是对象（数组不算） |
 *
 * ## 两处刻意「先放行、后面再判」
 *
 * 1. **`format` / `version` 的形状对了但值不对**：由 `requireBundle()` 判 400
 *    「不是本平台的工程包」/「工程包版本不受支持：N」。在这里拦会让「版本不对」
 *    看起来像「请求封装错了」—— 而前者是用户该换一份包，后者是前端该改代码。
 * 2. **`assets` 为空**：`requireBundle()` 也判（「工程包资产数量不合理」），
 *    因为计划与导入共用那一句。这里只判「是不是数组」。
 *
 * ## `exportedAt` 为什么过一遍 `Number()`
 *
 * 它是 `Long`（epoch 毫秒），`legacyBodyLong()` 交出十进制字符串（主键会到 19 位）。
 * epoch 毫秒现在约 `1.8e12`，稳稳在 `Number.MAX_SAFE_INTEGER` 内 —— 转 `number`
 * 只在这个已知的安全范围里发生。反过来（全程用字符串）会让契约里的
 * `exportedAt: number` 变成 `string`，而前端只是把它显示成时间。
 *
 * ## 为什么逐条判元素的四个字段
 *
 * `ScadaBundleAsset` 是四个非空属性，Jackson 对元素缺键抛变换异常 → 同一句
 * 「请求体缺失、格式错误或 Content-Type 不受支持」。放行一条缺 `content` 的资产
 * 会让 `requireBundle()` 之后的 `fromBundleContent(undefined, …)` 在
 * `objectOf()` 里静默得到 `null` —— 于是那条资产「导入成功、内容是 `{}`」。
 */
function bundleOf(body: Readonly<Record<string, unknown>>): ScadaBundle {
  const format = legacyBodyText(body, 'format')
  const version = legacyBodyInt(body, 'version')
  const revision = legacyBodyText(body, 'revision')
  const exportedAt = legacyBodyLong(body, 'exportedAt')
  const assets = body.assets
  const layout = body.layout
  if (
    format === null || format === undefined
    || version === null || version === undefined
    || revision === null || revision === undefined
    || exportedAt === null || exportedAt === undefined
    || !Array.isArray(assets)
    || layout === null || layout === undefined
    || typeof layout !== 'object' || Array.isArray(layout)
  ) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  const parsed: ScadaBundleAsset[] = []
  for (const asset of assets) {
    // 元素必须是**普通对象**：`null`、数组、字符串都不算
    // （Jackson 对 `List<ScadaBundleAsset>` 的元素同样抛变换异常）。
    if (asset === null || typeof asset !== 'object' || Array.isArray(asset)) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    const item = asset as Readonly<Record<string, unknown>>
    const code = legacyBodyText(item, 'code')
    const name = legacyBodyText(item, 'name')
    const kind = legacyBodyText(item, 'kind')
    const content = item.content
    if (
      code === null || code === undefined
      || name === null || name === undefined
      || kind === null || kind === undefined
      || content === null || content === undefined
      || typeof content !== 'object' || Array.isArray(content)
    ) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    parsed.push({ code, name, kind, content: content as Record<string, unknown> })
  }
  return {
    format,
    version,
    revision,
    exportedAt: Number(exportedAt),
    assets: parsed,
    layout: layout as Record<string, unknown>,
  }
}

/**
 * `?overwrite=` 查询参数（`val overwrite: Boolean? by call.queryParameters`）。
 *
 * 三条边界都照 Kotlin：
 *
 * | 输入 | Kotlin | 这里 |
 * | --- | --- | --- |
 * | 不带 | `null` → `overwrite == true` 为 false（**不覆盖**） | `false` |
 * | `true` / `false` | 转成布尔 | 同 |
 * | `1` / `TRUE` / `yes` / 空串 | `toBooleanStrictOrNull()` 给 `null` → Ktor 抛 `ParameterConversionException` → 400 `请求参数 overwrite 格式错误` | 400（同一句） |
 *
 * 复用 `optionalBooleanOf()`（`@zjarlin/system-foundation/backend`）？不复用：
 * 那个函数是 `system-foundation` 的**查询条件**判据，它的文案是
 * `请求参数 <name> 格式错误`、语义是「`null` = 不筛选」。这里三条都需要，
 * 但引入一个跨域依赖只为 6 行判据，会让 `scada-asset` 的依赖面多一个 `system/**` 包
 * —— 而这条端点的判据只有一处。写在本地、把上面那张表留在注释里，读的人不必跳包。
 */
function overwriteOf(request: Request): boolean {
  const raw = searchParamOf(request, 'overwrite')
  if (raw === null) {
    return false
  }
  if (raw === 'true') return true
  if (raw === 'false') return false
  throw platformError('validation', '请求参数 overwrite 格式错误')
}

/**
 * 一个**必填**的文本查询参数（`val kind: String by call.queryParameters`）。
 *
 * 与 Kotlin 的两条边界逐字一致：
 *
 * - 完全不带这个参数 → 400 `请求参数 <name> 不能为空`；
 * - 重复键 → 400 `请求参数 <name> 格式错误`（`legacySingleParameter()` 的判据）。
 *
 * `?kind=`（空串）**不**在这里报错：Ktor 的 `String` 委托收空串，判它非法是
 * `archived()` 里那个「八种 kind」的白名单 —— 于是 `?kind=` 得到的是
 * 「回收站类型或分页参数无效」而不是「不能为空」。这两句被前端分成不同提示
 * （前者是「选一个类型」，后者是「参数丢了」）。
 */
function requiredTextOf(query: URLSearchParams, name: string): string {
  const raw = legacySingleParameter(query, name)
  if (raw === null) {
    throw platformError('validation', `请求参数 ${name} 不能为空`)
  }
  return raw
}

/**
 * 一个**可选**的文本查询参数（`val assetId: String? by call.queryParameters`）。
 *
 * 与 {@link requiredTextOf} 的差别只有一条：缺键回 `null` 而不是 400。重复键**仍然**
 * 是 400 `请求参数 <name> 格式错误` —— `String?` 委托与 `String` 委托在 Ktor 里走
 * 同一条解析路径，可空只影响「没有这个键」时的结局。`?assetId=`（空串）也照原样
 * 交出空串，判它非法是 service 的 int64 判据（Kotlin 同一处）。
 */
function optionalTextOf(query: URLSearchParams, name: string): string | null {
  return legacySingleParameter(query, name)
}

/**
 * 一个**必填**的 `Long` 查询参数（`val from: Long by call.queryParameters`）。
 *
 * 与 {@link requiredIntOf} 唯一的差别是范围：`Long` 收 int64（毫秒时间戳随便过），
 * `Int` 只到 21 亿 —— 按 int32 判 `?from=1765000000000` 会把每一条历史请求变成 400。
 *
 * 返回十进制字符串（19 位编号过 `Number` 丢精度，而 `assetId` 就是那个量级）。
 * 时间戳那两处由调用方 `Number(...)`：它们本来就小于 2^53，且要比大小。
 */
function requiredLongOf(query: URLSearchParams, name: string): string {
  return convertToInt64(requiredTextOf(query, name), name)
}

/**
 * 一个**必填**的 `Int` 查询参数（`val pageNo: Int by call.queryParameters`）。
 *
 * 缺键是「不能为空」，形状/范围不对是「格式错误」—— 由 `convertToInt32()` 判，
 * 判据与 `legacyOptionalInt()` 相同（int32 上下界 + 不接受空格与小数点）。
 */
function requiredIntOf(query: URLSearchParams, name: string): number {
  return convertToInt32(requiredTextOf(query, name), name)
}

/**
 * `PUT /runtime` 的请求体 → `ScadaRuntimeConfiguration`。
 *
 * 五个字段全部**必填**：Kotlin 的 `ScadaRuntimeConfiguration` 是五个非空属性，
 * Jackson 对缺键抛 `ContentTransformationException` → 同一句
 * `请求体缺失、格式错误或 Content-Type 不受支持`。所以 `null` / `undefined`
 * 一律按「形状不对」处理，**不**兜默认值 —— 一次漏传 `enabled` 被兜成 `false`
 * 会让采集静默停掉，而用户以为自己只是改了周期。
 *
 * 数字走 `legacyBodyLong()` / `legacyBodyInt()` 而不是 `typeof raw === 'number'`：
 * Jackson 对 `Long` / `Int` 收 `"1000"` 这种字符串、对浮点**截断**
 * （`1000.9` → `1000`），两个助手逐条照抄了那张实测表。写死成「只收 number」
 * 会让同一个 Avue 表单在 JVM 上通过、在 TS 上 400。
 *
 * `intervalMillis` 用 `Long` 那一条（Kotlin 是 `Long`）、`retentionDays` 用 `Int`
 * 那一条（Kotlin 是 `Int`）：两者的边界不同（int32 / int64），越界都回同一句形状错误。
 * `expectedRevision` 是 `String`，走 `legacyBodyText()` —— 它对数字/布尔转文本，
 * 与 Jackson 的 `String` 反序列化同口径。
 */
function runtimeConfigurationOf(body: Readonly<Record<string, unknown>>): ScadaRuntimeConfiguration {
  const expectedRevision = legacyBodyText(body, 'expectedRevision')
  const enabled = legacyBodyBool(body, 'enabled')
  const intervalMillis = legacyBodyLong(body, 'intervalMillis')
  const historyEnabled = legacyBodyBool(body, 'historyEnabled')
  const retentionDays = legacyBodyInt(body, 'retentionDays')
  if (
    expectedRevision === null || expectedRevision === undefined
    || enabled === null || enabled === undefined
    || intervalMillis === null || intervalMillis === undefined
    || historyEnabled === null || historyEnabled === undefined
    || retentionDays === null || retentionDays === undefined
  ) {
    throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
  }
  return {
    expectedRevision,
    enabled,
    // `legacyBodyLong()` 交出的是十进制字符串（主键会到 19 位，不能过 `number`），
    // 而周期最大 3600000 —— 转 `number` 只在这个已知的小范围里发生，
    // 且紧接着就被 service 的区间校验挡住越界值。
    intervalMillis: Number(intervalMillis),
    historyEnabled,
    retentionDays,
  }
}

/**
 * 已注册、未实现的端点。
 *
 * 这张表**手写**是必须的：`defineRouteApp` 从 `app.routes` 反查实现，反查不到
 * 没实现的东西。每一条都在 `tests/scada-di.test.ts`（本包）与
 * `backend-ts/tests/contracts/scada-pages.test.ts`（协议层）里有「带令牌 404、
 * 匿名 401」的断言 —— 没有断言的 reserved 会变成「声明了、既没实现也没报错」。
 *
 * 顺序照抄 `IotScadaAssetController.installEndpoints()`，方便与源码逐条对读。
 */
const SCADA_PAGE_RESERVED: readonly RouteSpec[] = [
  // **这张表现在是空的**：43 条端点全部实现（R3.52 把最后一条
  // `POST /flows/{code}/run` 也接上了）。
  //
  // 空表不是「删掉这张表」—— `ApiController` 的 `reserved` 抽象成员还在，
  // 而它的语义是「已注册但未实现」：一条都没有时它就是空数组。保留常量本身
  // 是为了让以后新增一条「声明了但暂时不实现」的端点有地方放，
  // 也让 `tests/scada-di.test.ts` 那条「43 = 实现数 + reserved 数」的断言
  // 有个可以继续对读的锚点。
  //
  // 下面这一长串注释是历史（每迁一批就在这里划掉一批），保留它们是因为
  // 「哪条端点什么时候迁的」在这份文件里比在台账里更好查 —— 台账按轮次写，
  // 这里按 Kotlin 的 `installEndpoints()` 顺序写。
  //
  // 发布与回滚**已实现**（见上面的路由树），所以这张表里一条都不剩。
  // 图元库的读侧四条（`/symbols`、`/symbols/archived`、`/symbols/changes`、
  // `/symbols/changes/{changeId}`）与写侧三条（`PUT /symbols`、`/symbols/delete`、
  // `/symbols/restore`）都已实现（见上面的路由树），所以不在这张表里。
  // 图元库与资产库的打包三条（`/symbols/bundle` 与 `/bundle` 各三条）**已实现**
  // （见上面的路由树），所以这张表里一条都不剩。
  // 资产库的保存与回收站：`GET /state` / `POST /delete-resource` / `GET /archived` /
  // `PUT /drawings` / `PUT /resource` / `POST /restore-resource` **都已实现**，
  // 所以这张表里一条都不剩。
  // 预览两条（`/preview` 与 `/control-preview`）**已经实现**（R3.50，见上面的路由树），
  // 所以这张表里一条都不剩它们。
  // 画面动作（`POST /actions`）**已实现**（R3.51）：六种 `type` 里
  // `SET_VARIABLE` 与 `WRITE_INPUT`（解析后落成前一种或 `WRITE_DEVICE`）能执行，
  // 另四种是显式 400 并写明缺什么 —— 那四种仍然是「TS 宿主现在没有的能力」，
  // 但它们已经是**已注册的实现**（处理器在，只是对那四个分支回 400）。
  // 接口资产：`GET /apis/{code}` 与 `POST /default-apis` 都已实现（见上面的路由树），
  // 所以不在这张表里。
  // 点表（变量/函数）：四条**全部实现**（`GET` 导出两条、`POST` 校验两条、`PUT` 保存两条），
  // 所以这张表里一条都不剩。
  // 流程三条**全部实现**：`GET /flows` 与 `GET /flows/{code}`（R3.40）、
  // `POST /flows/{code}/run`（R3.52 —— 十一类节点里九类纯 TS，两类设备节点
  // 回显式 400）。
]
