/**
 * `/system/oauth2-token` 的旧协议路由：三条端点。
 *
 * ## 为什么是 `new Elysia()` 直接写，而不是登记一份 runtime_resource
 *
 * 先走过的正是那条路（给 `system-runtime-crud` 加 `scopes` + `deleteKey` 两个开关），
 * 撤回的原因不是「麻烦」，是**这条控制器的六条判据与通用 CRUD 相反**，
 * 逐条实测见 `service/token-read.ts` 文件头的表。要用登记表达它得再加四个开关
 * （分页参数必填、条件全忽略、排序固定、删除恒 true），而「runtime-crud 的登记
 * 能表达什么」本身是一条需要守住的边界。三条端点、一个投影、两条条件，写出来
 * 比加四个开关加起来还短。
 *
 * ## 端点表（实测 `:48099`，带令牌）
 *
 * | 方法 | 路径 | 结果 |
 * | --- | --- | --- |
 * | `GET` | `/system/oauth2-token/page` | 200 `{list, total}` |
 * | `DELETE` | `/system/oauth2-token/delete` | 200 `true`（`?accessToken=` 必填） |
 * | `DELETE` | `/system/oauth2-token/delete-list` | 200 `true`（`?accessTokens=` 必填，**重复键**） |
 * | 其余 | `/get` / `/create` / `/update` / `/export-excel` / `/simple-list` … | 404 `请求地址不存在` |
 *
 * 表里最后一行是**故意**的：这张表的 CRUD 能力在 JVM 上只暴露了「列 + 强退」，
 * 没有新建 / 改 / 详情。所以这里不注册它们 —— 注册了会让匿名矩阵从 `404|404`
 * 变成 `405|401`，那是「端点存在」的信号。
 *
 * ## 405 与 404 的分工由框架给
 *
 * `page` 上 `POST` / `PUT` / `DELETE` 回 **405 空体**（静态路径、方法不匹配），
 * `delete` 上 `POST` / `PUT` 回 405，`GET /delete` 回 405。这些都是
 * `defineRouteApp` + 适配器的既有判据，本文件不额外写：
 *
 * ```
 * POST   /system/oauth2-token/page    → 405
 * DELETE /system/oauth2-token/page    → 405
 * GET    /system/oauth2-token/delete  → 405
 * ```
 *
 * ## 三条端点的入参解析，逐字照抄 `legacy-parameters.ts`
 *
 * `pageNo` / `pageSize` 是**委托参数**（重复键 400、缺键 400、空串 400、
 * 越 int32 400）：它们走 `legacySingleParameter` + `javaIntOrNullOf` 那一套，
 * 与 `system-post` 的 `postPageNoOf()` 是同一份判据 —— 只是那边缺键时**有默认值**
 * （`?: 1` / `?: 10`），这边缺键时**是 400**。
 *
 * `accessToken` 是**委托参数**（重复键 400）；`accessTokens` 是**重复键收集**
 * （`getAll`），逗号不切分。
 *
 * 那三个解析函数是 `export` 的，但**不在**包的 `backend/index.ts` 再导出：
 * 它们的作用域就是这一个控制器。导出是为了让用例能逐格验失败文案 ——
 * 文案是用户可见的契约（`请求参数 pageNo 不能为空` vs `请求参数 pageNo 格式错误`
 * 在前端是两条不同提示），而只经 HTTP 验的话每条格子都要造一次请求。
 */
import { platformError, type HttpContext } from '@zjarlin/platform-http/shared'
import {
  ApiController,
  defineRouteApp,
  type AnyElysia,
  type RouteApp,
} from '@zjarlin/platform-http/backend'
import { legacySingleParameter } from '@zjarlin/system-api/backend'
import { javaIntOrNullOf } from '@zjarlin/scalar-kit'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { TokenReadService, tenantOf } from '../service/token-read.ts'

/** `/system/oauth2-token`，与 Kotlin `OAuth2TokenController` 的 `routeKey` 逐字一致。 */
const TOKEN_ROUTE_KEY = '/system/oauth2-token'

/** 接口库的分栏名。三条端点同属「令牌」，拆栏会让侧边栏多出三个单条目的组。 */
const TOKEN_DOC_TAG = 'OAuth2 令牌'

/**
 * 三条端点的文档字段。
 *
 * 与 `system-post` 的 `crudDetailOf(POST_META, …)` 不同，这里手写标题：
 * 这三条不是九个 CRUD 操作里的任何一条（`page` 是、但 `delete` 的语义不是
 * 「删除一条记录」而是「强制下线」），套那套词表会得到「删除令牌」这种
 * 描述不了行为的标题。
 */
function docOf(summary: string): { readonly summary: string; readonly tags: string[] } {
  return { summary, tags: [TOKEN_DOC_TAG] }
}

/**
 * `/system/oauth2-token` 的三条路由。
 *
 * `@Single(ApiController)`：容器里一份，`routeAppsOf()` 在装配期一次取齐
 * （与其余 Controller 同一条路径，见 `backend-ts` 的 `controllers.generated.ts`）。
 */
@Single(ApiController)
export class TokenController extends ApiController {
  readonly routeKey = TOKEN_ROUTE_KEY
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(TokenReadService) private readonly read: TokenReadService) {
    super()
    // 在构造函数末尾赋值而不是字段初始化器：与 `PostController` 同一条理由
    // （TS 的求值顺序是 `super()` → 字段初始化器 → 参数属性赋值，字段初始化器
    // 阶段 `this.read` 还是 `undefined`）。
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return defineRouteApp<HttpContext>(this.routeKey, (app: AnyElysia) =>
      app
        .get('/page', ({ request, context }) => {
          const query = searchParamsOf(request)
          /**
           * 三条 `const` 的顺序就是 JVM 的解析顺序：`pageNo` → `pageSize`。
           *
           * **不要**内联进 `read.page(...)`：内联之后「哪个参数先报错」取决于
           * 实参求值顺序，而 JVM 是 `pageNo` 在前。实测
           * `?pageSize=abc&pageNo=abc` 在 JVM 上报的是 `pageNo`。
           */
          const pageNo = requiredIntOf(query, 'pageNo')
          const pageSize = requiredIntOf(query, 'pageSize')
          return this.read.page(pageNo, pageSize, tenantOf(context))
        }, { detail: docOf('查询访问令牌分页') })
        .delete('/delete', ({ request, context }) => {
          const accessToken = requiredTokenOf(queryOf(request), 'accessToken')
          return this.read.remove(accessToken, tenantOf(context))
        }, { detail: docOf('强制下线一个访问令牌') })
        .delete('/delete-list', ({ request, context }) => {
          const tokens = requiredTokensOf(queryOf(request))
          return this.read.removeList(tokens, tenantOf(context))
        }, { detail: docOf('强制下线一批访问令牌') }),
    )
  }
}

function queryOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

function searchParamsOf(request: Request): URLSearchParams {
  return new URL(request.url).searchParams
}

/**
 * `pageNo` / `pageSize`：**必填**的 int32。
 *
 * 三档全有实测（`:48099`）：
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | 完全没有这个键 | 400 `请求参数 pageNo 不能为空` |
 * | `?pageNo=`（空串）/ `?pageNo=%20`（空格）/ `abc` / `1.0` / 越 int32 | 400 `请求参数 pageNo 格式错误` |
 * | `?pageNo=1&pageNo=2`（重复键） | 400 `请求参数 pageNo 格式错误` |
 *
 * 与 `system-post` 的 `postPageNoOf()` 只差一处：那边缺键回默认值（`?: 1`），
 * 这边缺键是 400。所以**不能**复用那个函数 —— 复用会把「必填」变成「可选」，
 * 而那正是这条控制器与通用 `CrudController` 的第一条差别。
 */
export function requiredIntOf(query: URLSearchParams, name: string): number {
  const raw = legacySingleParameter(query, name)
  if (raw === null) {
    throw platformError('validation', `请求参数 ${name} 不能为空`)
  }
  const parsed = javaIntOrNullOf(raw)
  if (parsed === null) {
    throw platformError('validation', `请求参数 ${name} 格式错误`)
  }
  return parsed
}

/**
 * `accessToken`：必填的委托参数，**过 trim 判空**。
 *
 * 实测两档：
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | `?accessToken=` / `?accessToken=%20` | 400 `访问令牌不能为空` |
 * | 完全没有这个键 | 400 `请求参数 accessToken 不能为空` |
 *
 * 两句话不同是照抄：第一句是业务校验（拿到空串之后判），第二句是框架的缺参文案。
 * trim 之后的**值**仍然要 trim：`?accessToken=%20zz-a` 在 JVM 上能删掉 `zz-a`
 * （实测），说明它 trim 完再查，而不是带空格去比。
 */
export function requiredTokenOf(query: URLSearchParams, name: string): string {
  const raw = legacySingleParameter(query, name)
  if (raw === null) {
    throw platformError('validation', `请求参数 ${name} 不能为空`)
  }
  const token = raw.trim()
  if (token.length === 0) {
    throw platformError('validation', '访问令牌不能为空')
  }
  return token
}

/**
 * `accessTokens`：必填的**重复键**收集，逗号**不**切分。
 *
 * 实测（`:48099`，四条各一次）：
 *
 * | 请求 | 结果 |
 * | --- | --- |
 * | 完全没有这个键 | 400 `请求参数 accessTokens 不能为空` |
 * | `?accessTokens=` / `%20` | 400 `访问令牌不能为空` |
 * | `?accessTokens=a,b`（逗号） | 200 `true`，但**一行都没删** —— 它把 `a,b` 当一个令牌 |
 * | `?accessTokens=a&accessTokens=b` | 200 `true`，两行都删了 |
 * | `?accessTokens=a&accessTokens=`（有一个空） | 400 `访问令牌不能为空` |
 *
 * 最后一行是这一族最容易写错的地方：**任意一个**空值就整批 400，不是「跳过空的」。
 * 所以 trim 与判空必须发生在**逐个元素**上，且任何一个不合格就抛。
 *
 * 逗号不切分与 `/system/oauth2-token/delete?accessToken=a,b` 一致（那里也是整串比）。
 * 这与 `?ids=1,2` 那一族**相反**，不能统一：`ids` 是编号列表（逗号切分有实测依据），
 * `accessTokens` 是原文列表（令牌本身可能含逗号，切了就删错行）。
 */
export function requiredTokensOf(query: URLSearchParams): readonly string[] {
  const values = query.getAll('accessTokens')
  if (values.length === 0) {
    throw platformError('validation', '请求参数 accessTokens 不能为空')
  }
  const tokens = values.map((value) => value.trim())
  if (tokens.some((token) => token.length === 0)) {
    throw platformError('validation', '访问令牌不能为空')
  }
  return tokens
}
