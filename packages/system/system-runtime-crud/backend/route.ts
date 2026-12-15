import { KtorUrlDecodeException, ktorDecodeUrlPathPart } from '@zjarlin/platform-wire/backend'
import { createRoutePlugin, LEGACY_BODY_SHAPE_ERROR, receiveObjectBody, requirePrincipalOf, type AnyElysia } from '@zjarlin/platform-http/backend'
import { platformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import type { RuntimeCrudApi } from './database-runtime.ts'

const ROUTE_KEY = '/runtime-crud'

/**
 * 这六条在接口库里归到哪一栏。
 *
 * 与 `system-file` / `system-sms` 一样只用**一个**中文栏目名：六条是同一个
 * `runtime_resource` 登记表上的六个动作，拆栏会让「资源清单 / 描述符 / 分页 / 写入」
 * 散在不同抽屉里 —— 而它们从来是连着用的（列表页先取清单，再取描述符，再分页）。
 */
const RUNTIME_CRUD_DOC_TAG = '运行期 CRUD'

/** 一条端点的文档字段，直接喂给 `createRoutePlugin` 的 `{ detail }`。 */
interface RuntimeCrudRouteDetail {
  readonly summary: string
  readonly tags: string[]
}

/**
 * 一句话说明 + 栏目。
 *
 * ## 为什么不复用 `crudDetailOf`
 *
 * 那九句（`crudDetailOf` 的动作词表）来自 `@zjarlin/system-api`，而本包**不依赖**
 * 它 —— 本包是「运行期才知道表长什么样」的那一层，连 `system-api` 的雪花发号器
 * 都是可选端口（见 `database-runtime.ts` 的 `RUNTIME_CRUD_ID_GENERATOR` 注释）。
 * 为了九句中文标题引入一个反向依赖，等于把「不该搬进运行期 CRUD 的平台契约」
 * 搬了回来。
 *
 * ## 为什么标题里不带资源编码
 *
 * `/runtime-crud/{code}/page` 的 `code` 是**调用方给的任意字符串**（`runtime_resource`
 * 登记表的行），不是固定名词。所以标题只能描述动作：「分页查询运行期资源」，
 * 不能是「分页查询订单」。具体是哪个资源，接口库的卡片上由路径参数显示。
 */
function docOf(summary: string): RuntimeCrudRouteDetail {
  return { summary, tags: [RUNTIME_CRUD_DOC_TAG] }
}

/**
 * `/runtime-crud/**` 的旧协议路由（六个端点）。
 *
 * ## 为什么它终于是 `new Elysia()`
 *
 * 迁移前这六条写在 `@zjarlin/system-api` 的 `legacy-app.ts` 里：一张手写的
 * `BUILTIN_ROUTES` 声明表 + `builtinRequest` 里的一串 `if (path === … && method === …)`。
 * 那让**协议适配器**成了唯一知道「运行时 CRUD 有哪些端点」的地方 —— 每加一个操作
 * 都要改适配器，而适配器是公共层，改它等于给所有模块冒风险。
 *
 * 现在端点表由 `app.routes` 反查，适配器只剩信封 / 鉴权 / 404 / 405。
 * 这也是适配器里**最后一批**手写分支；搬完之后 `官方 Elysia App` 不再有
 * 业务路径知识。
 *
 * ## 动态段为什么不读 Elysia 的 `params.code`
 *
 * 实测（bun 1.4.2 + elysia，2026-11-22）：
 *
 * | 请求路径 | `params.code` |
 * | --- | --- |
 * | `/runtime-crud/orders/metadata` | `"orders"` |
 * | `/runtime-crud/a%2Fb/metadata` | `"a%2Fb"`（**没解码**） |
 * | `/runtime-crud/%E0%A4%A/metadata` | `undefined`（解码失败被丢掉） |
 * | `/runtime-crud/%zz/metadata` | `undefined` |
 *
 * 后两行是缺陷来源：旧协议对非法百分号回的是 **400 `资源编码非法`**（
 * `decodeResourceCode` 的 `decodeURIComponent` 抛错），而 `params.code` 已经把它
 * 变成 `undefined` —— 那条 400 会静默退化成「资源不存在」或 500。
 *
 * 所以这里从转发请求的 URL 原文里取第 3 段再自己解码。转发请求的 URL 是
 * `http://localhost${path}${search}`（见 `platform-http` 的 `urlOf`），`path` 已由
 * 适配器按 Ktor 的规则归一过（逐段解码 + 段内 `/` 重新转义成 `%2F`），所以这条
 * 取法与迁移前 `runtime[1]` 的取值逐字等价。
 */
export function runtimeCrudHttpPlugin(runtime: RuntimeCrudApi): AnyElysia {
  return createRoutePlugin<HttpContext>(ROUTE_KEY, (app) =>
    app
      // 只有 `GET`：其它方法在适配器层就是 405 空体（静态路径），走不到这里。
      .get('/resources', ({ context }) => runtime.resources(context), {
        detail: docOf('查询已登记的运行期资源清单'),
      })
      // 两条**只读辅助端点**（「数据表登记」页已退役，端点保留给表结构内省与草案生成）：
      // `/tables` 回答「库里有什么表」，`/registration/draft` 回答「这张表该登记成什么样」。
      // 它们都是静态路径（不是 `/:code/...`），所以在适配器上「方法不匹配 → 405 空体」
      // 而不是 404 —— 与 `/resources` 同一档。
      .get('/tables', ({ context }) => runtime.registrableTables(context), {
        detail: docOf('查询可登记为运行期资源的表'),
      })
      .get('/registration/draft', ({ request, context }) =>
        runtime.registrationDraft(context, draftRequestOf(request)), {
        detail: docOf('按表结构生成资源登记草案'),
      })
      .get('/:code/metadata', ({ request, context }) =>
        runtime.metadata(resourceCodeOf(request), context), {
        detail: docOf('查询资源描述符（列定义与主键）'),
      })
      .get('/:code/page', ({ request, context }) =>
        runtime.page(resourceCodeOf(request), context, queryRecordOf(request)), {
        detail: docOf('分页查询资源记录'),
      })
      .post('/:code/create', ({ request, rawBody, context }) =>
        runtime.create(resourceCodeOf(request), context, receiveObjectBody(rawBody)), {
        detail: docOf('新建资源记录'),
      })
      .put('/:code/update', ({ request, rawBody, context }) =>
        runtime.update(resourceCodeOf(request), context, receiveObjectBody(rawBody)), {
        detail: docOf('更新资源记录'),
      })
      .delete('/:code/delete', ({ request, context }) => {
        const id = new URL(request.url).searchParams.get('id')?.trim() ?? ''
        if (id.length === 0) {
          // 与 Kotlin 的 `call.request.queryParameters["id"] ?: throw` 同位置：
          // **在路由边界**拒绝，不把空主键交给数据层（那里只能报「资源不存在」，
          // 前端会以为记录被删了）。
          throw platformError('validation', '缺少主键')
        }
        return runtime.delete(resourceCodeOf(request), context, id)
      }, {
        detail: docOf('删除资源记录'),
      }),
  )
}

/**
 * `path` 的第 3 段（`/runtime-crud/<code>/<operation>`），**已由适配器解码**。
 *
 * 这里不再自己 `decodeURIComponent`：这条请求能走到处理器，说明适配器的
 * `routePath()` 已经把请求路径按 Ktor 的 `decodeURLPart` 逐段解过一遍 ——
 * 解不开的请求在那一层就变成了 `400 请求体缺失、格式错误或 Content-Type 不受支持`
 * （见 `system-api/backend/legacy-app.ts` 的 `routePath`），根本进不到这里。
 *
 * ## 早先这里有一个自造的判据
 *
 * 上一版是 `decodeURIComponent(segment)` + `catch → 400 资源编码非法`，
 * 注释还写着「文案逐字对齐迁移前的 `decodeResourceCode`」。**两句话都不成立**：
 *
 * 1. Kotlin 冻结源里没有任何一处 `资源编码非法`（`grep -rn` 在 `okm-lib` 上零命中），
 *    `RuntimeCrudController.kt` 的六条端点只有 `缺少资源编码`（`code` 为 null 时）；
 * 2. 二次解码会把已经解开的段再解一遍 —— `%2525` 在这里被解成 `%`，
 *    而 JVM 上它是字面量 `%25`。
 *
 * 实测（`:48099`，2026-12-02）：`/runtime-crud/%25zz/metadata` 在 JVM 上是
 * `404 资源不存在`（`code` = `%zz`，查不到），旧 TS 回 `400 资源编码非法`。
 * 也就是说那个 catch 分支在真实链路上**永远进不去**，只是把一条正确的 404
 * 替成了错误的 400。
 */
function resourceCodeOf(request: Request): string {
  // 单次、按 Ktor 规则解码：`call.parameters["code"]` 给的正是这个值。
  // 不用 `decodeURIComponent`（对截断 UTF-8 的行为与 Ktor 相反），
  // 也不解两次（实测 JVM：`%2525` → 字面量 `%25`、`%41` → `A`、`sim%75lator` → 命中）。
  const segment = new URL(request.url).pathname.split('/')[2] ?? ''
  try {
    return ktorDecodeUrlPathPart(segment)
  } catch (error) {
    // 真实链路上走不到这里：适配器的 `routePath()` 先解一遍，解不开就回 400，
    // 请求进不了处理器。但**进程内直接调**（用例、桌面壳、全栈装配）没有适配器，
    // 让 `KtorUrlDecodeException` 漏出去会变成 500 `服务器内部错误` ——
    // 同一个输入在两条通道上给出 400 / 500 两份答案，正是本仓反复记的那类分叉。
    // 所以这里补成同一句 400：文案与 Ktor 的 `respondRequestBodyError()` 共用。
    if (error instanceof KtorUrlDecodeException) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    throw error
  }
}

/**
 * 查询串 → 普通对象（`page` 的入参形状）。
 *
 * **重复键取最后一个**，与 `recordOf` / `Map` 语义一致：旧协议里 `?pageNo=2&pageNo=1`
 * 在 runtime CRUD 上走的就是这条通道，与 `legacySingleParameter`（重复键 400）
 * 是两个不同的端点族，不要合并。
 */
/**
 * 草案请求的参数。
 *
 * `columns` 用**逗号分隔**而不是重复键：它与既有 `?ids=a,b` 那族同形（本仓的
 * 查询串约定），而重复键在 `/page` 上已经被「取最后一个」占了 —— 两套语义共存
 * 会让「`columns=a&columns=b` 到底登记几列」变成一个要试才知道的问题。
 *
 * 表名缺失交给 `RuntimeCrud.registrationDraft()` 报 400（与 `delete` 缺 `id`
 * 同一处置：**在方法里**拒绝，不在路由边界复制一遍判据）。
 */
function draftRequestOf(request: Request): {
  readonly table: string
  readonly code?: string
  readonly columns?: readonly string[]
  readonly tenantColumn?: string
  readonly title?: string
} {
  const params = new URL(request.url).searchParams
  const text = (key: string): string | undefined => {
    const value = params.get(key)?.trim()
    return value === undefined || value.length === 0 ? undefined : value
  }
  const columns = params.get('columns')
    ?.split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  const table = text('table')
  const code = text('code')
  const tenantColumn = text('tenantColumn')
  const title = text('title')
  return {
    // 缺表名时留空串：判据在 `registrationDraft()` 里（一处，不是两处）。
    table: table ?? '',
    ...(code === undefined ? {} : { code }),
    ...(columns === undefined || columns.length === 0 ? {} : { columns }),
    ...(tenantColumn === undefined ? {} : { tenantColumn }),
    ...(title === undefined ? {} : { title }),
  }
}

function queryRecordOf(request: Request): Readonly<Record<string, string>> {
  const result: Record<string, string> = {}
  for (const [key, value] of new URL(request.url).searchParams) {
    result[key] = value
  }
  return result
}
