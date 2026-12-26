import { Elysia, type AnyElysia } from "elysia"

/**
 * 重新导出 `AnyElysia`：功能包写「循环注册多条路由」的辅助函数时需要它
 * （`let app: AnyElysia = …` 逐步 `.get()`），而从 `elysia` 直接 import 会让
 * 每个功能包各自依赖一次 Elysia —— 本层是唯一该知道 Elysia 存在的地方。
 */
export type { AnyElysia }

import { installRouteAspects, withCallFrame } from "./aspects.ts"
import { installRouteAuthAspect } from "./route-auth.ts"
import { installRouteLog } from "./route-log.ts"
import {
  ROUTE_CLIENT_IP,
  ROUTE_ORIGINAL_METHOD,
  clientIpOf,
  isHeadRequest,
  originalMethodOf,
} from "./request-facts.ts"
import {
  isPlatformError,
  isRawRouteResponse,
  platformError,
  rawRouteResponse,
  type RawRouteResponse,
} from "@zjarlin/platform-http-contract/shared"
import { parseJsonPreservingIntegers } from "@zjarlin/json-kit/shared"
import {
  installMultipartErrorFactory,
  jsonNumberValue,
  parseJsonTextPreservingNumbers,
} from "@zjarlin/platform-wire/backend"

/** 字节端点的「原样返回」形状，定义在契约包里（适配器那一层也要用它）。 */
export type { RawRouteResponse } from "@zjarlin/platform-http-contract/shared"
export { isRawRouteResponse, rawRouteResponse } from "@zjarlin/platform-http-contract/shared"

/**
 * 「这条请求不归本模块处理」的哨兵。
 *
 * 与 `@zjarlin/system-api` 的 `NOT_HANDLED` 是**同一个符号**
 * （`Symbol.for("zjarlin.platform-http.not-handled")`）：路由模块在上层包里，
 * 但「没命中」这个信号必须由平台层定义 —— 否则 `system-api` 与功能包各自
 * `Symbol()` 一个，`===` 永远为假，于是每条请求都被当成「已处理」。
 */
export const NOT_HANDLED: unique symbol = Symbol.for("zjarlin.platform-http.not-handled")

/** 错误回传标记：`onError` 把「什么错」原样带回，不在这里决定 HTTP 语义。 */
export const ROUTE_ERROR_MARK = "__zjarlinRouteError"

/**
 * 把「已鉴权的 `HttpContext`」从适配器带进 Elysia 处理器的挂载点。
 *
 * 为什么不走 `app.handle(request, { ... })` 的第二个参数：实测该参数**不会**出现在
 * 处理器的 `context` 里（`(ctx) => Object.keys(ctx)` 只有 `set/store/request/path/
 * qi/error/status/redirect/route/body/params/query/headers/cookie` 十四项），
 * 于是「传进去」与「丢掉」在运行时完全同形 —— 一个静默失效的通道。
 *
 * 挂在 `Request` 上是被实测支持的：`app.handle()` **不复制** 请求对象
 * （`ctx.request === 传入的那个` 为 `true`，`Object.isExtensible` 也为 `true`），
 * 所以 `defineHttpPlugin` 用 `.derive()` 在这个符号上取值，处理器就能拿到主体。
 */
export const ROUTE_CONTEXT: unique symbol = Symbol.for("zjarlin.platform-http.route-context")

/**
 * 客户端发来的**原始请求体文本**（已按 UTF-8 解出、**未**解析）。
 *
 * 为什么除了 Elysia 的 `body` 还要留一份原文：旧协议里同一个请求体有**两条**
 * 解析路径，判据还不同 ——
 *
 * - `call.receive<T>()`（`change-parent` / `move` / `catalog/sync`）：只认
 *   `application/json`，`text/plain` + 合法 JSON 也是 400；字面量 `null` 也是 400。
 * - `call.receiveText()` + 自己 `readValue`（`list-by-condition`）：不看
 *   Content-Type，空体 / 空白体 / 字面量 `null` 都当「不带条件」。
 *
 * Elysia 的 `body` 分不出这两条：`text/plain` 下它是**字符串**、`null` 下是
 * `null`，两者都能被误读成「合法值」。原文能分 —— 所以留一份。
 */
export const RAW_BODY: unique symbol = Symbol.for("zjarlin.platform-http.raw-body")

/**
 * 客户端发来的**原始请求体字节**（未解码、未解析）。
 *
 * 与 {@link RAW_BODY} 是同一件事的另一种形态：`RAW_BODY` 给「要看原文才能分判据」
 * 的 JSON 端点（UTF-8 文本），这一位给「字节本身就是载荷」的二进制端点。
 *
 * ## 为什么二进制端点不能走 `RAW_BODY`
 *
 * `RAW_BODY` 走的是 `request.text()`，它对任意字节都成功（按 UTF-8 解码，
 * 坏的替换成 U+FFFD）—— 也就是说，**一次有损转换在读的那一刻就发生了**，
 * 而调用方看不出差别。实测（`/tmp/elysia-spike/binprobe.ts`）：`[0x00,0xff,0x10,0x89]`
 * 经 `text()` 往返之后头四个字节已经变了。
 *
 * 所以二进制端点的原文走 `arrayBuffer()`，挂在**另一个**符号上。两个都挂而不是
 * 二选一：`rawBody` 是 `.derive()` 里恒在的字段，二进制端点拿到空串就够（它不该
 * 用文本通道），而少挂一个符号的症状是「`undefined` 被当成 `Uint8Array` 用」。
 */
export const RAW_BYTES: unique symbol = Symbol.for("zjarlin.platform-http.raw-bytes")

/**
 * 「这条响应是 `onError` 造的」的响应头标记。
 *
 * ## 为什么不能靠 `Content-Type: application/json` 判
 *
 * 二进制端点也会产出 `application/json`：`/infra/file/content/{id}` 的
 * `Content-Type` 取自**记录里的 MIME**，所以下载一个 `.json` 文件得到的就是
 * `application/json`，把它当成错误信封去解析，文件内容会被当成业务错误。
 *
 * 也不能靠「响应里有 `__zjarlinRouteError` 键」判：那要求先把整个响应体读成文本，
 * 而一个 2 GiB 的文件下载会因此多解码一遍（`Response.clone()` 同样要缓冲）。
 *
 * 所以用一个**只有本层会写的响应头**。它对外不可见：非二进制端点的错误响应会被
 * 适配器整个重建成信封（`errorResponse`），这个头不出现在任何真实响应里。
 */
export const ROUTE_ERROR_HEADER = "x-zjarlin-route-error"

/**
 * 「这个错误带业务码」的标记符号。
 *
 * 两件事都靠它：`defineHttpPlugin` 用它**认出**带业务码的错误（Elysia 的 `onError`
 * 里拿到的就是原始 JS 错误对象），适配器用它**重建**业务码错误。
 *
 * 不用「有没有 `code` 字段」判：第三方库的带 `code` 错误会被误伤
 * （`pg` 的 `error.code = '23505'` 是 SQLSTATE，塞进 `body.code` 会变成 `23505`）。
 * 符号不会被序列化、也不会被 `Object.assign` 顺手带上，语义是明确的「这是业务码」。
 */
export const ROUTE_BUSINESS_CODE: unique symbol = Symbol.for(
  "zjarlin.platform-http.business-code",
)

/**
 * 由 `onError` 塞进响应体的错误载荷。
 *
 * 与 `PlatformErrorLike` 同形，外加一个**可选的业务码**。
 *
 * 为什么要带业务码：旧协议里除了四类平台错误，还有一类「HTTP 恒 200、`body.code`
 * 是具体业务码」的错误（Kotlin `BusinessException`，例如
 * `1002002005 超级管理员角色不允许修改`）。它由 `system-api` 的
 * `LegacyBusinessError` 承载，而那个类的身份靠 `instanceof` 判定。
 *
 * 穿过 Elysia 时对象必然被序列化（Elysia 只回 Response），`instanceof` 一定失效。
 * 若不显式带一个标记，这一路只能还原成通用 `Error`，于是 `1002002005` 被
 * 归一成 500「服务器内部错误」—— 前端就再也分不出「超管不可改」和「服务崩了」。
 * 实测就是这条：`PUT /system/role/update {id:1}` 从 200/1002002005 变成 200/500。
 */
interface RouteErrorPayload {
  readonly kind: string
  readonly status: number
  readonly message: string
  /** 业务码（Kotlin `BaseException.code`）；只有业务码错误才有。 */
  readonly businessCode?: number
}

/**
 * 「路由没命中」的专用 kind。
 *
 * 必须与 `notFound`（资源查不到）分开：旧协议对它们给的是**两种**响应
 * ——「路径不存在」是 404 信封 +`请求地址不存在`，「资源查不到」是 200 信封 +
 * `code: 404` +`请求资源不存在`。合成一种会让「端点没迁」看起来像「数据被删了」。
 */
const ROUTE_MISS_KIND = "routeMiss"

/** 一条路由在模块声明里的语义标注。 */
export interface RouteMeta {
  /** 允许匿名访问；缺省表示必须先有主体。 */
  readonly anonymous?: boolean
  /**
   * 请求体按**原始字节**转发给处理器（不交给 Elysia 解析）。
   *
   * 不标注时 `forwardedRequest` 一个字节都不转发（理由见那里的说明：Elysia 的强制
   * 解析会把坏 JSON 的文案换成它自己的）。所以收 multipart / octet-stream 的端点
   * 必须标注，否则处理器拿不到体 —— 实测（`/tmp/elysia-spike/fwd.ts`）不转发时
   * `request.formData()` 抛 `Body already used`。
   *
   * **与 {@link rawResponse} 是两个独立的开关**，它们在真实端点上并不同时出现：
   * `/infra/file/upload` 收 multipart 但回的是 JSON 信封（`{"code":0,"data":"/infra/file/content/1"}`），
   * `/infra/file/content/{id}` 回字节但请求体是空的。合成一个开关的后果是上传响应
   * 丢掉信封（前端 `.data` 变成 `undefined`）。
   */
  readonly rawBody?: boolean
  /**
   * 处理器返回的 `Response` **原样**交回，不套 JSON 信封。
   *
   * 不标注时信封层对返回值做 `JSON.stringify`，`Uint8Array` 会变成
   * `{"0":1,"1":2,…}`，`206` / `ETag` / `Content-Range` / `Content-Disposition`
   * 全被抹掉，而状态码恒为 200 —— 前端只看到「图片裂了」。
   * 实测（`/tmp/elysia-spike/binprobe.ts`）：同一个 `Uint8Array(5)` 直接返回是
   * `[1,2,3,4,5]`，包一层信封就是对象。
   *
   * 这条端点的**错误**仍走 JSON 信封（业务码 / 校验），所以响应侧要有一个
   * 「这是错误信封还是文件字节」的判据 —— 见 {@link ROUTE_ERROR_HEADER}。
   */
  readonly rawResponse?: boolean
  /**
   * 一句话说明，成为 OpenAPI 的 `summary`。
   *
   * 为什么这几个文档字段放在 `detail` 而不是另建一张端点声明表：`detail` 是 Elysia
   * 唯一的自由元数据槽，`app.routes[i].hooks.detail` 原样保留（与 `anonymous` 同一
   * 条实测结论）。写在路由注册的那一行上，改路径时说明就在旁边；另建表则会出现
   * 「路径改了、说明留在旧表里」——而那种漂移没有任何报错。
   */
  readonly summary?: string
  /** 详细说明，成为 OpenAPI 的 `description`（允许换行）。 */
  readonly description?: string
  /** 分组标签，成为 OpenAPI 的 `tags`；接口库按它做分栏。 */
  readonly tags?: readonly string[]
  /** 标记为已弃用，成为 OpenAPI 的 `deprecated`。 */
  readonly deprecated?: boolean
  /**
   * 内部通道：**不作为业务接口出现在 OpenAPI 文档里**（例如文档端点自己）。
   *
   * 与 `anonymous` 是两个维度：前者管「要不要主体」，这一位管「要不要发布」。
   * 合成一个的后果是「为了隐藏文档端点而把它设成非匿名」，而那会立刻 401 ——
   * 前端拿不到文档，症状是接口库同步「总是失败」。
   */
  readonly internal?: boolean
}

/**
 * 把平台鉴权切面使用的 `anonymous` 并入 Elysia 的 `detail` 类型。
 *
 * 运行期这个键本来就原样保存在 `hooks.detail` 上，插件路由的鉴权切面也读它。
 * 缺了这层增补，官方 `.get(..., { detail: { anonymous: true } })` 会被 Elysia 的
 * `DocumentDecoration` 类型拒绝，迁移时只能写 `as never`。
 *
 * `rawBody` / `rawResponse` 暂不增补：插件入口还没有实现对应的字节通道，
 * 先让类型拒绝，避免写出「声明了但运行期没有效果」的端点。
 */
declare module "elysia" {
  interface DocumentDecoration {
    /** 允许匿名访问，由平台鉴权切面读取。 */
    anonymous?: boolean
  }
}

/**
 * 一条路由的**传入形状**（`params` / `query` / `body` / `headers` 的 JSON Schema）。
 *
 * 来源是 Elysia 自己的 `hooks`，不是另写一份：功能包已经用 TypeBox 声明了校验规则
 * （`{ query: t.Object({ pageNo: t.Number() }) }`），Elysia 在注册那一刻就把它翻成了
 * JSON Schema（`{type:'object', required:[…], properties:{…}}`）。再抄一份到
 * `detail` 里，等于让同一件事有两个真源，而校验与文档必然会漂移。
 *
 * 只有当路由真的声明了对应校验时才有这个键：没声明就是「不知道」，不是「空对象」。
 */
export interface RouteInput {
  readonly params?: unknown
  readonly query?: unknown
  readonly body?: unknown
  readonly headers?: unknown
}

/**
 * 一个功能包的后端路由。
 *
 * 为什么包一层而不是直接暴露 `Elysia`：
 *
 * 1. **路由表由实现推导，不手抄。** `app.routes` 是 Elysia 自己的注册结果，用它反查
 *    `(方法, 路径)` 就不存在「声明了没实现」/「实现了忘了声明」这一整类缺陷 ——
 *    旧设计里这张表只能靠用例守（`system-api` 的「声明集合 = 能认领的集合」）。
 * 2. **HTTP 语义留在唯一的协议适配器里。** Elysia 的 404 同时覆盖「路径不存在」与
 *    「路径存在但方法不对」，而旧协议对这两者给出**不同**响应（404 信封 / 405 空体）。
 *    本层只把 404 翻成 {@link NOT_HANDLED} 交回给适配器，由它按声明表判 405。
 * 3. **不绑定 Bun。** 只用 `app.handle(Request): Promise<Response>`，同一个 app
 *    既能挂 `Bun.serve`，也能被契约测试当内存处理器直接调用（不需要起端口）。
 */
export interface HttpPlugin<Ctx extends RouteHttpContext = RouteHttpContext> {
  /**
   * 形状标记，供上层适配器用 `=== true` 判「这是 Elysia 路由」。
   *
   * 为什么需要它：适配器在 `system-api`（下层包），本接口在 `platform-http`，
   * 两者都不该 import 对方的实现类，所以 `instanceof` 用不了；而 `routeKey` /
   * `routes` / `handle` 这三个成员，手写模块也有 —— 按成员推断会把两种来源
   * 混成一条分支，然后其中一种静默拿到另一种的调用约定。
   */
  readonly __routeApp: true
  /** Elysia 前缀，例如 `/system/area`；与 Kotlin `Controller.routeKey` 逐字一致。 */
  readonly routeKey: string
  /** 本模块真实注册过的全部 `(方法, 路径)`，路径已含前缀。 */
  readonly routes: readonly RouteSpec[]
  /**
   * 「在路由表里、但**没有实现**」的那些端点（{@link defineHttpPlugin} 的第三个入参）。
   *
   * 为什么单独留一份而不是在 {@link routes} 的元素上打标记：多份用例对 `routes` 做
   * 逐字断言（`route-app.test.ts`、`system-post` / `system-area` / `system-auth` 的
   * 路由表用例），往里塞一个只对文档有意义的键，会让那些断言红成「路由表变了」。
   *
   * 谁需要它：OpenAPI 文档。`routes` 是「实现 + 预留」合并后的结果，而文档要描述的
   * 是**能调的端点** —— 少读这一份，文档会把未实现的端点一起发布出去，接口库于是
   * 为它们各生成一张卡片，点「测试」得到 404，看起来像后端坏了。
   *
   * 可选（`?`）：手写模块（用例里的假 `HttpPlugin`）没有这份清单，读的地方按空表处理。
   */
  readonly reserved?: readonly RouteSpec[]
  /**
   * 处理一条请求。
   *
   * `path` 是**已去掉 API 前缀**的路径（`/system/area/tree`）与已解析的 `query`；
   * 传这两个而不是让本层再切一次，是因为适配器已经算过一遍，再算一次就会有两份
   * 「前缀怎么切」的实现，而它们一定会漂移。
   */
  handle(input: HttpPluginRequest<Ctx>): Promise<unknown | typeof NOT_HANDLED>
}

/**
 * 交给 {@link HttpPlugin.handle} 的一次请求。
 *
 * `Ctx` 泛型只服务于一个目的：让**功能包**能把自己的完整身份载体类型（`HttpContext`）传进来，
 * 而不是被迫在路由层做类型断言，也不是这里再造一个「上下文」概念。
 *
 * 本层只声明它会用到的两个字段（{@link RouteHttpContext}），因为
 * `platform-http` 不该反向依赖 `system-api` 的 `LoginPrincipal`（那个类型带
 * `roles` / `permissions` / `userType`，是上层协议的一部分）。但功能包的
 * `handle` 要把上下文原样交给 service，而 service 的参数类型是完整的
 * `HttpContext` —— 若这里锁死成窄类型，每个功能包都得写一次 `as HttpContext`，
 * 那正是「用断言绕过类型检查、把错误推到运行时」的形态。
 */
export interface HttpPluginRequest<Ctx extends RouteHttpContext = RouteHttpContext> {
  readonly request: Request
  /** 去掉了 API 前缀的路径，例如 `/system/area/tree`。 */
  readonly path: string
  /** 原始查询串（未重新编码）。 */
  readonly query: URLSearchParams
  /**
   * 已鉴权的 `HttpContext`。
   *
   * **由适配器在分发之前解析好**，不是路由自己从 `Authorization` 头里解——
   * 旧协议的次序是「路由匹配 → 鉴权 → 参数解析 → 实现」，而 Elysia 的
   * `beforeHandle` 排在**请求体解析之后**（实测：无令牌 + 坏 JSON 直接得到
   * `JSON Parse error`，`beforeHandle` 根本没跑）。把鉴权放进 Elysia，
   * `POST /system/dept/create` 带坏 JSON 会从 JVM 的 401 变成 400，
   * 错误文案因此泄露「这个端点存在」。
   *
   * 所以鉴权留在适配器（它天然在分发之前），路由只消费结果。
   * 处理器可以用 {@link requirePrincipalOf} 取主体，读库/读请求体都在其后。
   */
  readonly context: Ctx
  /**
   * 客户端的套接字对端地址；`null` 表示「这个宿主拿不到」（进程内直接 `handle()`
   * 的用例、没有 socket 的桌面壳）。
   *
   * 缺省（`undefined`）与 `null` 分开：前者是「没传这条通道」，后者是「问了、确实没有」。
   * 缺省时 {@link forwardedRequest} 不挂符号，`clientIpOf()` 也回 `null` —— 两条
   * 路殊途同归是有意的（调用点不必区分），但类型上保留差别，免得将来有人把
   * 「没接这条线」当成「客户端地址为空」去排障。
   */
  readonly clientIp?: string | null
  /**
   * 适配器**改写方法之前**的那个方法（目前只有 `'HEAD'` 一种来源）。
   *
   * 缺省表示「没被改写」—— 那不是「等于 `request.method`」的另一种写法，
   * 而是「这一层不关心」。读它请用 {@link originalMethodOf} /
   * {@link isHeadRequest}，别在处理器里直接摸符号。
   */
  readonly originalMethod?: string
}

/**
 * 路由可见的那部分身份载体（`HttpContext` 的结构子集）。
 *
 * 只声明路由真的会用的两个字段，不 import `system-api` 的类型 —— 那会让
 * `platform-http` 反向依赖上层包。结构上它是 `HttpContext` 的子集，适配器
 * 直接把自己的上下文传进来即可。
 */
export interface RouteHttpContext {
  readonly principal?: { readonly userId: number; readonly tenantId?: string | null } | null | undefined
  readonly visitTenantId?: string | null | undefined
}

/**
 * 一条已注册路由：一个元素只表达**一个方法**（详见 `system-api` 的同名说明）。
 *
 * 文档字段（`summary` / `description` / `tags` / `deprecated` / `input`）**只在声明时
 * 出现**，没声明就不写这个键。这条判据不是风格：多份用例对这个数组做逐字断言
 * （`route-app.test.ts`、`system-area` / `system-auth` / `system-post` 的路由表用例），
 * 塞一个 `summary: undefined` 进去会让它们全部变红，而报错信息看起来像「路由表变了」。
 */
export interface RouteSpec {
  readonly method: string
  readonly path: string
  readonly anonymous?: boolean
  /** 请求体按原始字节转发（见 {@link RouteMeta.rawBody}）。 */
  readonly rawBody?: boolean
  /** 响应原样返回、不套信封（见 {@link RouteMeta.rawResponse}）。 */
  readonly rawResponse?: boolean
  /** 一句话说明（见 {@link RouteMeta.summary}）。 */
  readonly summary?: string
  /** 详细说明（见 {@link RouteMeta.description}）。 */
  readonly description?: string
  /** 分组标签（见 {@link RouteMeta.tags}）。 */
  readonly tags?: readonly string[]
  /** 已弃用（见 {@link RouteMeta.deprecated}）。 */
  readonly deprecated?: boolean
  /** 传入形状的 JSON Schema（见 {@link RouteInput}）。 */
  readonly input?: RouteInput
  /** 内部通道，不发布到 OpenAPI 文档（见 {@link RouteMeta.internal}）。 */
  readonly internal?: boolean
}

/**
 * Elysia 在**没有 `window` 的宿主**里默认走 AOT：把整棵路由树编译成一个函数。
 *
 * AOT 产物是 `new Function(...)`，会被任何带 `script-src 'self'` 的 CSP 直接拦下
 * （实测：AOT + CSP → 抛 `Evaluating a string as JavaScript violates ...`；
 * 非 AOT 同场景 200）。组件截图与浏览器验收夹具都跑在严格 CSP 的页面里，
 * 所以这里固定 `aot: false`，把「能否在这类宿主里跑」变成编译期事实而不是部署期惊喜。
 *
 * 代价：非 AOT 的 `HEAD` 不再自动派生自 `GET`（实测 `HEAD` → 404）。
 * 旧协议的 `HEAD` 语义本来就由适配器负责（它把 `HEAD` 重派给 `GET` 再丢 body），
 * 本层不依赖 Elysia 的派生行为，因此没有功能损失。
 */
const ELYSIA_OPTIONS = { aot: false } as const

/**
 * 建一个功能包的路由。
 *
 * ```ts
 * export function areaHttpPlugin(area: AreaApi): HttpPlugin {
 *   return defineHttpPlugin("/system/area", (app) => app
 *     .get("/tree", ({ query }) => area.tree(query.keyword))
 *     .get("/get-by-ip", ({ query }) => area.nameByIp(query.ip)))
 * }
 * ```
 *
 * `configure` 收到的是**已带前缀**的实例：写路径时不重复写 `/system/area`，
 * 而 `app.routes` 拿到的是含前缀的完整路径，两边不会出现「一处带前缀一处不带」。
 */
export function defineHttpPlugin<Ctx extends RouteHttpContext = RouteHttpContext>(
  routeKey: string,
  /**
   * 收到的是 `AnyElysia` 而不是 `Elysia<"", …>`。
   *
   * Elysia 的类型是**链式累积**的：`.get()` 返回的实例在 `Routes` 泛型上多一项，
   * 于是 `(app: Elysia) => Elysia` 这种写法要求「每加一条路由都回到空类型」，
   * 在 `exactOptionalPropertyTypes` 下直接编译失败（实测 TS2375，报的是
   * `onStart` 不兼容 —— 真正的原因是整串泛型不匹配）。
   * `AnyElysia` 是官方给出的「任意累积结果」类型，用它就能把
   * 「用户的链式写法」与「本层只关心 handle/routes」这两件事分开。
   */
  configure: (app: AnyElysia) => AnyElysia,
  /**
   * **尚未实现、但必须出现在路由表里**的端点。
   *
   * 为什么需要它：旧协议里「路由匹配 → 鉴权 → 参数解析 → 实现」是四个**独立**步骤，
   * 未迁移的端点仍然是一条真实路由，匿名访问得到 401、带令牌访问得到 404
   * （「端点没迁」）。如果它们干脆不在路由表里，匿名探测就会拿到 404，
   * 于是外部能靠 401/404 的差别把「哪些端点还没迁」读出来 —— 这是原设计明令禁止的
   * （见 `system-api` 的 `LegacyRouteModule.routes` 注释）。
   *
   * `defineHttpPlugin` 从 `app.routes` 反查实现，反查不到未实现的东西，
   * 所以这类端点只能显式补。它不是「声明表」的复活：已实现的端点一律由代码推导，
   * 两边不会漂移；这里只列**确定没有实现**的那些，且每条都配一个用例证明
   * 它确实回 `NOT_HANDLED`（否则就变成「声明了但既没实现也没报错」）。
   */
  reserved?: readonly RouteSpec[],
): HttpPlugin<Ctx> {
  assertRouteKey(routeKey)
  /**
   * 路由实例。它比 `new Elysia(...)` 多一件事：**注册 handler 时把它包一层切面**
   * （见 `aspects.ts`）。这件事放在这里而不是每个功能包里，是为了让「非匿名路由
   * 一律需要主体」成为结构性事实，而不是每条路由上记得写的一句话。
   *
   * 没有任何切面登记时行为逐字相同：包装函数在分发时发现切面为空，直接调用原
   * handler 并返回它的原值（同步处理器仍然同步返回）。
   */
  // 默认装上「非匿名路由必须有主体」这条切面。它是**幂等**的：每个 Controller
  // 建 HttpPlugin 时都会调一次，但同一个进程里只会有一条（按 id 判）。
  //
  // 装在 `defineHttpPlugin` 里而不是宿主的启动代码里，是为了让「没有装配任何鉴权」
  // 这件事不再可能：这个包是唯一的 Elysia 创建点（Studio 约束），
  // 于是「这个包建出来的路由一定受保护」就成了结构性事实。
  installRouteAuthAspect()
  // multipart 的 400 文案是语义错误，但解码器住在 `platform-wire`（不认识错误模型）。
  // 在这里把契约包的 `platformError` 交过去，两个包最终产出的错误对象形状仍然只有一份。
  // 幂等：`installMultipartErrorFactory` 每次只换一个进程级变量，重复调用没有副作用。
  installMultipartErrorFactory((message) => platformError('validation', message))
  const elysia = new Elysia({ ...ELYSIA_OPTIONS, prefix: routeKey }) as unknown as Elysia
  // 不传 `packageName`：路由的签名靠 `marked('Route')` 就能唯一选中，
  // 而包名在这里只能靠推断（`import.meta.url` 深到具体文件），
  // 推断错的症状是「按包名写的切点静默不命中」—— 不写比写错好。
  installRouteAspects(elysia)
  /**
   * 访问日志的三个钩子，**排在平台自己的 `onError` / `onAfterHandle` 之前**。
   *
   * 顺序是 Elysia 的硬语义，不是风格：`onError` 是「第一个返回非空值的处理器赢」，
   * 而下面平台的 `onError` 一定会 `return` 错误信封 —— 日志排在它后面就永远不执行，
   * 且没有任何报错。`onAfterHandle` 同理：平台那条会把 `rawRouteResponse` 换成
   * 真 `Response`，日志里看到的就不再是处理器的原返回值。
   *
   * 收的是**建了一半**的实例（它只挂钩子、返回 void），不是链尾 `use()` 一个子应用：
   * 少一层「子应用作用域与 `as: 'global'` 谁赢」的推理。
   */
  installRouteLog(elysia, { routeKey })
  const app = configure(
    elysia
      /**
       * 把「适配器已经算好的两样东西」暴露给处理器。
       *
       * `as: "global"`：`defineHttpPlugin` 之后再 `use()` 进来的子应用也要能拿到，
       * 而不是只有本实例直接注册的那几条。实测 `onAfterHandle` 等 hook 对
       * `use()` 进来的子应用生效，`derive` 同理。
       *
       * 取值来源是挂载在 `Request` 上的两个符号（见 {@link ROUTE_CONTEXT} /
       * {@link RAW_BODY}）。取不到时给 `null` / `""` 而不是抛错：功能包的用例
       * 会直接调 `handle`（不经过适配器）并自己传 `context`，那条路径上
       * 由 {@link defineHttpPlugin} 在转发前挂好符号；真取不到说明装配缺陷，
       * 此时 `requirePrincipalOf` 会给 401，同样不会静默放行。
       */
      .derive({ as: "global" }, ({ request }) => ({
        context: (request as unknown as Record<symbol, unknown>)[ROUTE_CONTEXT] as
          | RouteHttpContext
          | undefined,
        rawBody: ((request as unknown as Record<symbol, unknown>)[RAW_BODY] as string | undefined) ?? "",
        /**
         * 原始请求体字节；只有 `detail.rawBody === true` 的路由才有值。
         *
         * 刻意**不给** `?? new Uint8Array(0)` 这类兜底：`undefined` 是一个有意义的
         * 信号（「这条路没声明 rawBody」），把它抹成空数组会让漏声明看起来像
         * 「客户端发了个空文件」，而报错会晚到「文件内容不能为空」那一步。
         */
        rawBytes: (request as unknown as Record<symbol, unknown>)[RAW_BYTES] as Uint8Array | undefined,
      }))
      .onError(
      ({ code, error, set }) => {
        // `code` 在「handler 抛了未分类异常」时是 `undefined`（实测），
        // 类型上也如实是 `string | number | undefined`，这里只做归一。
        const payload = errorPayloadOf(typeof code === "string" ? code : undefined, error)
        // 与响应体里的 `ROUTE_ERROR_MARK` 同一个用途的第二条通道 —— 供二进制端点
        // 在不读体的前提下认出「这是错误信封，不是文件字节」。见 {@link ROUTE_ERROR_HEADER}。
        set.headers[ROUTE_ERROR_HEADER] = "1"
        // 状态码恒为 200：旧协议把业务码放在信封 `code` 里，HTTP 恒 200
        // （见 `system-api` 的 `errorResponse`）。这里不翻译文案，只把错误原样
        // 带回调用方 —— 决定对外形状的是适配器，不是路由。
        //
        // 这里**也不打日志**：失败请求的那一条由 `installRouteLog` 挂的钩子写，
        // 而它排在前面（见上面那段顺序说明）。在这个 `return` 之后补一句日志是
        // 死代码 —— Elysia 的 `onError` 是「第一个返回非空值者赢」。
        set.status = 200
        return { [ROUTE_ERROR_MARK]: payload }
      },
    )
      /**
       * 处理器把「已完成的 `Response`」交回来时，在这里换成真的 `Response`。
       *
       * ## 为什么必须有这一钩子
       *
       * Elysia 对处理器的返回值只有两条路：`Response` 原样写出，**其余一律
       * `JSON.stringify`**。而 {@link rawRouteResponse} 返回的是普通对象
       * `{ __rawResponse: true, response }` —— 它那个 `response` 字段是 `Response`，
       * 而 `Response` 的字段全是不可枚举的 getter，于是序列化得到的是字面的
       * `{"__rawResponse":true,"response":{}}`：状态码变 `200`、`content-type`
       * 变 `application/json`、body 变那 38 个字节。
       *
       * 这个失效**不报错**。四条形态逐条实测过：`204` 变 `200` + 那串对象、
       * SSE 流被当成普通对象一次性序列化、`PUT` 的成功响应多出一层、`handle()`
       * 这一层仍然诚实地说「这是 rawResponse」—— 于是只断言 `isRawRouteResponse()`
       * 的用例全绿，而客户端拿到的是 `{}`。
       *
       * 所以判据放在这里，让「包一层」与「直接返回 `Response`」在运行时同义。
       * 两个都留：功能包写法上更该直接 `return new Response(...)`（少一层、类型也
       * 更直白），但这条通道不能只靠「大家记得别包」来维持 —— 它的失败方式太安静。
       */
      .onAfterHandle({ as: "global" }, ({ response }) =>
        // 返回 `undefined` 是 no-op（Elysia 用它表示「不改动响应」），所以普通
        // JSON 端点不受影响。
        isRawRouteResponse(response) ? response.response : undefined,
      ),
  )

  // 「这条请求是不是字节端点」的判据**只在建路由时算一次**：`app.routes` 是静态的，
  // 每次请求重新扫一遍等于把 8 条端点的匹配成本加到 280 条端点的每条请求上。
  const wantsRawBodyRoute = routeMatcher(app, (route) => route.rawBody === true)
  const wantsRawResponseRoute = routeMatcher(app, (route) => route.rawResponse === true)

  return {
    __routeApp: true,
    routeKey,
    routes: mergeRoutes(routeSpecsOf(app), reserved ?? []),
    reserved: reserved ?? [],
    async handle({ request, path, query, context, originalMethod, clientIp }: HttpPluginRequest<Ctx>) {
      // 查询串**原样**转发，不重新序列化。
      //
      // 两步都不是省事：
      //
      // 1. `new URLSearchParams(query.toString())` 会重新编码，`+` / 空格 / 重复键
      //    顺序都可能变；而旧协议对重复键有**硬语义**（`legacySingleParameter` 在
      //    `?pageNo=2&pageNo=1` 时抛 400，182 逐条实测过）。
      // 2. 转发的是**客户端原始字节**（`rawSearchOf`），不是适配器解析出来的那份。
      //    适配器的 `query` 已经按 Ktor 的两条通道解过（键不解 `+`、值解 `+`、
      //    UTF-8 走最大子部分替换），再 `toString()` 会把 `+` 变成 `%2B`、
      //    把 `\uFFFD` 变成 `%EF%BF%BD` —— 处理器拿到的值虽然「语义相同」，
      //    但与 JVM 上 `call.request.queryParameters` 逐字节不同的那些格子
      //    （`a+b` 的键、`%C0%80` 的值）就再也测不出来了。
      const search = rawSearchOf(request) ?? query.toString()
      /**
       * 请求体：**原字节读出来再交给 Elysia 解析**，而不是把「已解析的 JSON 值」
       * 重新序列化。
       *
       * 上一版走的是后者（`JSON.stringify(body)` + `content-type: application/json`），
       * 它有一个只在异常输入下才暴露的缺陷：**读不出字节就等于改掉了请求**。
       *
       * | 客户端发的 | 上一版转发的 | 处理器看到 | JVM |
       * | --- | --- | --- | --- |
       * | 无体 + `content-type: application/json` | 空 JSON 体 | `JSON Parse error: Unexpected end of JSON input` → 被归成 500 | 400 |
       * | `content-type: text/plain` + 合法 JSON | 改写成 `application/json` | 得到**对象**，看不出「Content-Type 不受支持」 | 400 |
       * | 字面量 `null` | `null` | 同上（`null` 与「没体」同形） | 依端点而定 |
       *
       * 所以这里改成「把原字节读出来、用原字节重建请求」：Content-Type 原样保留、
       * 字节原样保留，Elysia 的解析结果与真实服务端收到的一致；同时把原文挂到
       * `Request` 的 {@link RAW_BODY} 符号上，处理器要复刻 `receive<T>()` 与
       * `receiveText()` 两条不同判据时不必再读一次流（读过会 `Body already used`）。
       *
       * 流只能用一次：这里唯一一次 `arrayBuffer()` 之后，转发出去的是**新建**
       * 的 `Request`，它的 body 来自内存里的字节，不会与外层抢同一个流。
       */
      // 同一 `routeKey` 下可以有多个 HttpPlugin（旧协议把不同子路径分给不同模块，
      // 例如 `/iot/device` 同时挂着设备目录与装配工作台）。适配器按最长前缀
      // 逐个试，没命中的模块返回 NOT_HANDLED 再试下一个；读体函数会消耗
      // 原始 Request 的流，第二个模块于是读到空，带体的 PUT/POST 被误判成
      // 「请求体缺失」。把原字节缓存到**原始** Request 上：第一个模块读完后，
      // 后续模块复用同一份字节（含空的真实无体请求，用类型而非真值判定）。
      //
      // ## 为什么**只读字节**，文本由字节解出
      //
      // 原来的实现在这里按端点二选一读：文本端点 `request.text()`、字节端点
      // `request.arrayBuffer()`，并断言「同一 `routeKey` 下多个模块都声明 `rawBody`
      // 在上传端点上不存在（`/infra/file/*` 只有一块），字节通道不需要缓存」。
      // 那句话被 IoT 打破了：`/iot/product` 与 `/iot/device` 各挂着**两块**
      // Controller（资产目录一块、装配工作台一块），`/import` 只有资产那块声明
      // `rawBody: true`，而装配那块按装载顺序可能**先**跑 —— 它走文本通道把流读空，
      // 资产那块再 `arrayBuffer()` 已经一字不剩，于是每一次上传都变成
      // `请求体不是合法的 multipart/form-data`（而 `export-excel` /
      // `get-import-template` 全好，因为它们一个字节都不读）。
      //
      // 让字节通道也缓存**不够**：第一块已经把流换成了文本，缓存文本救不了字节。
      // 所以这里是「一次读取、两条通道共用」：原字节是唯一无损形态，文本由它按
      // UTF-8 解出 —— 与 `request.text()` 同一条解码规则（非法字节替换成 U+FFFD，
      // BOM 被吃掉），所以文本端点拿到的原文与改动前逐字节一致。
      const carrier = request as unknown as Record<symbol, unknown>
      const method = request.method.toUpperCase()
      // `wantsBytes` 只决定「要不要把字节交给处理器」：无论哪条通道，流都只读这一次。
      const wantsBytes = wantsRawBodyRoute(method, path)
      const cachedBytes = carrier[RAW_BYTES]
      const allBytes = cachedBytes instanceof Uint8Array ? cachedBytes : await readRawBytes(request)
      if (!(cachedBytes instanceof Uint8Array)) carrier[RAW_BYTES] = allBytes
      const cachedRaw = carrier[RAW_BODY]
      const raw = wantsBytes
        ? ""
        : typeof cachedRaw === "string" ? cachedRaw : textOfBytes(allBytes)
      if (!wantsBytes && typeof cachedRaw !== "string") carrier[RAW_BODY] = raw
      const bytes = wantsBytes ? allBytes : undefined
      /**
       * 分发时建一个**流程上下文**：服务层靠 `currentContext()` 取登录态，
       * 不必把 `HttpContext` 一路当形参传下去（见 `@zjarlin/aspectt/http` 的
       * `call-context.ts`）。
       *
       * 为什么建在这里而不是 Elysia 的 `derive`：`derive` 排在**请求体解析之后**，
       * 而这条链还要覆盖「解析失败」的路径；并且 `derive` 的产物只在处理器里可见，
       * 服务层看不到。`AsyncLocalStorage` 会跟着 `await` 一直传下去，两种都能覆盖。
       *
       * 同步处理器不受影响：`runInCall` 同步调用 `run` 并原样返回它的值。
       */
      const response = await withCallFrame(
        { context, routeKey, method, path },
        () => app.handle(
          forwardedRequest(urlOf(path, search), request, raw, context, bytes, originalMethod, clientIp),
        ),
      )

      /**
       * 声明了 `rawResponse` 的端点：响应**原样**交回，一个字节都不动。
       *
       * 判据是 {@link ROUTE_ERROR_HEADER}（`onError` 写的），不是 `Content-Type`
       * 也不是「体里有没有 `__zjarlinRouteError` 键」—— 两条都不成立，理由见那个符号。
       *
       * `404` 不进这一支：Elysia 的 404 只有「这条路径没匹配到」一种来源（业务 404
       * 在旧协议里恒为 `200` + `code:404`），而它要交给下面的 `isNotFound` 翻成
       * `NOT_HANDLED`，让适配器按声明表区分 404 信封与 405 空体。实测
       * `/infra/file/content/1/`（多一个尾斜杠）在 JVM 上是 404 信封（`f10.py`）。
       */
      if (wantsRawResponseRoute(method, path)
        && response.status !== 404
        && response.headers.get(ROUTE_ERROR_HEADER) !== "1") {
        return rawRouteResponse(response)
      }

      const text = await response.text()
      if (isNotFound(response, text)) {
        // 交回适配器：它按声明表区分「路径不存在」(404 信封) 与「方法不对」(405 空体)。
        return NOT_HANDLED
      }
      // **保真解析**：处理器写出的正文里，19 位整数与 `20.0` 这类数字 token 的原文
      // 只有在这次「读回来」时不经过 JS 数值才能留住（见 `shared` 的
      // `parseJsonPreservingNumbers`）。这里换成保真版不是「顺手升级」：
      // 不带它时上游 `JSON.rawJSON` 标记到达这一层就丢，客户端看到的是被舍过的数
      // —— 实测 `9223372036854775807` 变 `9223372036854776000`。
      const payload = text.length === 0 ? null : parseJsonTextPreservingNumbers(text)
      const failure = errorPayloadOfPayload(payload)
      if (failure !== undefined && failure.kind === ROUTE_MISS_KIND) {
        // 交回适配器：它按声明表区分「路径不存在」(404 信封) 与「方法不对」(405 空体)。
        return NOT_HANDLED
      }
      if (failure !== undefined) {
        // 还原成错误对象。两种形状：
        //
        // - 业务码：外层按 {@link ROUTE_BUSINESS_CODE} 重建 `LegacyBusinessError`
        //   （`instanceof` 判定，所以不能用「长着 code 字段的普通 Error」冒充 ——
        //   `pg` 的 `error.code = '23505'` 会被误判成业务码）；
        // - 平台/未知：`platformError()` 的形状就是 `Error & {kind, status}`，
        //   适配器的 `isPlatformError` 只看形状，所以不需要 import 那个工厂。
        if (failure.businessCode !== undefined) {
          throw Object.assign(new Error(failure.message), {
            [ROUTE_BUSINESS_CODE]: failure.businessCode,
          })
        }
        throw Object.assign(new Error(failure.message), {
          kind: failure.kind,
          status: failure.status,
        })
      }
      return payload
    },
  }
}

/**
 * 从 Elysia 实例读出真实注册的路由。
 *
 * `detail` 是 Elysia 唯一的自由元数据槽（OpenAPI 生成器也读它），`anonymous`
 * 放在这里是实测可行的：`app.routes[i].hooks.detail` 原样保留。
 *
 * 文档字段（`summary` / `description` / `tags` / `deprecated`）走同一条通道；
 * `input` 则来自 Elysia 在注册时把 TypeBox 翻成的 JSON Schema
 * （`hooks.params` / `hooks.query` / `hooks.body` / `hooks.headers`，实测形状是
 * `{type:'object',required:[…],properties:{…}}`）。
 *
 * 每一个键都**只在有值时**才写进结果：多份用例对这个数组做逐字断言。
 */
export function routeSpecsOf(app: AnyElysia): readonly RouteSpec[] {
  const specs: RouteSpec[] = []
  for (const route of app.routes) {
    const method = String(route.method).toUpperCase()
    // `ALL` 不是真实方法，是 Elysia 的通配注册；旧协议没有对应语义，明确跳过
    // 而不是猜成 `GET` —— 猜错会让一条本该 405 的请求静默命中。
    if (method === "ALL" || method === "WS") continue
    const hooks = (route as { hooks?: RouteHooks }).hooks
    const detail = hooks?.detail
    const input = routeInputOf(hooks)
    const summary = textOf(detail?.summary)
    const description = textOf(detail?.description)
    const tags = Array.isArray(detail?.tags)
      ? detail.tags.filter((tag): tag is string => typeof tag === "string" && tag.trim() !== "")
      : []
    specs.push({
      method,
      path: route.path,
      ...(detail?.anonymous === true ? { anonymous: true } : {}),
      ...(detail?.rawBody === true ? { rawBody: true } : {}),
      ...(detail?.rawResponse === true ? { rawResponse: true } : {}),
      ...(summary === undefined ? {} : { summary }),
      ...(description === undefined ? {} : { description }),
      ...(tags.length === 0 ? {} : { tags }),
      ...(detail?.deprecated === true ? { deprecated: true } : {}),
      ...(detail?.internal === true ? { internal: true } : {}),
      ...(input === undefined ? {} : { input }),
    })
  }
  return specs
}

/** Elysia 注册结果里本层会读的那几格（其余 `compile` / `handler` 不碰）。 */
interface RouteHooks {
  readonly detail?: RouteMeta
  readonly params?: unknown
  readonly query?: unknown
  readonly body?: unknown
  readonly headers?: unknown
}

/**
 * 把 `hooks` 里的四个 schema 收成 {@link RouteInput}。
 *
 * 只收**对象形状**（`type === 'object'`）的那几个：Elysia 允许 `body` 是
 * `t.String()` 这类裸标量（`POST` 一条纯文本），而 OpenAPI 的 `requestBody` 要求
 * 一个 media type 下的 schema —— 对一个字符串 body 编造 `{"type":"string"}` 会
 * 声称「这个端点收 `"text"` 这样的 JSON」，而实际收的是原始正文。收不进来就留空，
 * 文档上少一段比多一段错的更有用。
 */
function routeInputOf(hooks: RouteHooks | undefined): RouteInput | undefined {
  if (hooks === undefined) return undefined
  const pick = (value: unknown): unknown =>
    value !== null && typeof value === "object"
      && (value as { type?: unknown }).type === "object" ? plainJsonOf(value) : undefined
  const input: RouteInput = {
    ...(pick(hooks.params) === undefined ? {} : { params: pick(hooks.params) }),
    ...(pick(hooks.query) === undefined ? {} : { query: pick(hooks.query) }),
    ...(pick(hooks.body) === undefined ? {} : { body: pick(hooks.body) }),
    ...(pick(hooks.headers) === undefined ? {} : { headers: pick(hooks.headers) }),
  }
  return Object.keys(input).length === 0 ? undefined : input
}

/**
 * TypeBox 的 schema 对象上挂着符号键（`Symbol(TypeBox.Kind)` / `Symbol(TypeBox.Optional)`）。
 *
 * `JSON.stringify` 会忽略它们（所以生成的文档本身没问题），但 `RouteSpec.input` 的
 * 声明是「JSON Schema」—— 留着符号就会让「这是 JSON」变成一句只在序列化时才成立的
 * 话：用例里 `toEqual` 对不上、结构化克隆抛错、跨进程（文档端点、未来的 CLI）也没法传。
 * 所以在这里做一次深拷贝收成纯 JSON。
 *
 * 只保留 JSON 能表达的值：函数、`undefined`、`Map` 一律丢掉 —— 它们本来就不该出现在
 * schema 里，静默留下只会把「写错了 schema」推迟到序列化那一刻。
 */
function plainJsonOf(value: unknown, depth = 0): unknown {
  if (depth > 32) return undefined
  if (value === null) return null
  if (typeof value === "string" || typeof value === "boolean") return value
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (Array.isArray(value)) {
    return value.map((item) => plainJsonOf(item, depth + 1)).filter((item) => item !== undefined)
  }
  if (typeof value !== "object") return undefined
  const source = value as Record<string, unknown>
  // 只认普通对象（与原型 `Object.prototype` 或 `null`）：类实例带方法与原型链，
  // 序列化之后会变成一个空对象，而那比「这里没有 schema」更容易误导。
  const prototype = Object.getPrototypeOf(source)
  if (prototype !== Object.prototype && prototype !== null) return undefined
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(source)) {
    const plain = plainJsonOf(item, depth + 1)
    if (plain !== undefined) result[key] = plain
  }
  return result
}

/** 非空文本；`'  '` 与 `''` 一样算没写（否则文档里会出现空标题）。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const text = value.trim()
  return text === "" ? undefined : text
}

/**
 * 「这条请求命中声明了 X 的路由吗」的判据（`rawBody` / `rawResponse` 各用一次）。
 *
 * ## 为什么需要自己匹配一次
 *
 * 「要不要转发请求体」「要不要原样交回响应」必须在**调用 `app.handle` 之前**
 * 决定：请求体是流，只能用一次，不能先转发再回退；响应一旦被 `response.text()`
 * 读过，字节就已经有损了。而那时 Elysia 还没做路由匹配。
 *
 * ## 为什么不用 Elysia 的匹配结果
 *
 * `app.handle()` 只回一个 `Response`，不回「命中了哪条路由」；从 `Response` 反推
 * 就只能在读完之后 —— 而读的那一刻转发已经发生了。所以这里用 `app.routes` 里的
 * 路径模板自己比一次。判据与 `system-api` 的 `pathMatches` 同形（`:name` 段通配、
 * 段数必须相等），**两边都是含 `routeKey` 的完整路径**：`app.routes[i].path` 带前缀，
 * `handle` 收到的 `path` 也带前缀（`HttpPluginRequest.path` 的定义是「去掉 API 前缀」，
 * 不是「去掉 routeKey」）。
 *
 * 段数严格相等这一条是必须的：`/content/:id` 不能吃掉 `/content/1/`（末段是空串，
 * 段数差一）—— JVM 对后者回 404 信封（`f10.py` 实测）。
 */
function routeMatcher(
  app: AnyElysia,
  declared: (route: RouteSpec) => boolean,
): (method: string, path: string) => boolean {
  const patterns = routeSpecsOf(app)
    .filter(declared)
    .map((route) => ({ method: route.method, segments: route.path.split("/") }))
  if (patterns.length === 0) return () => false
  return (method, path) => {
    const segments = path.split("/")
    return patterns.some((pattern) => pattern.method === method
      && pattern.segments.length === segments.length
      && pattern.segments.every((segment, index) => segment.startsWith(":") || segment === segments[index]))
  }
}

/** 错误 → 回传载荷。`kind` 决定适配器怎么映射，`status` 只在平台错误上才有意义。 */
function errorPayloadOf(code: string | undefined, error: unknown): RouteErrorPayload {
  // 业务码错误必须在平台错误**之前**判：两者都是「有 status/code 形状的对象」，
  // 顺序写反会让业务码被当成平台错误（`system-api` 的 `errorResponse` 里
  // 也是同一顺序，两处必须一致，否则业务码只在其中一层能活下来）。
  const businessCode = businessCodeOf(error)
  if (businessCode !== undefined) {
    return { kind: "business", status: 200, message: messageOf(error), businessCode }
  }
  if (isPlatformError(error)) {
    return { kind: error.kind, status: error.status, message: error.message }
  }
  if (code === "VALIDATION" || code === "PARSE") {
    // Elysia 的校验失败 → 平台的 `validation`：旧协议的 `请求参数 x 格式错误`
    // 走的就是这一支，报文由 Elysia 给出（带 `property` / `message`）。
    return { kind: "validation", status: 400, message: messageOf(error) }
  }
  if (isBodyParseFailure(error)) {
    // 旧协议对这个场景有固定文案 `JSON 格式非法`（`system-api` 的
    // `jsonObjectBody`），必须映射成 `validation`；否则「请求体写坏了」
    // 会变成 500「服务器内部错误」，用户与排查者都会去查服务端。
    return { kind: "validation", status: 400, message: "JSON 格式非法" }
  }
  if (code === "NOT_FOUND") {
    // **实测**：一旦挂了 `onError`，Elysia 会把「路由没命中」也送进来
    // （handler 是 `Error("NOT_FOUND")`）。这与处理器自己抛的业务 404 是两回事，
    // 所以这里的 `NOT_FOUND` 一律当「路由没命中」交回适配器 —— 业务 404 走的是
    // `isPlatformError` 那一支（`platformError("notFound")`），根本不进这里。
    return { kind: ROUTE_MISS_KIND, status: 404, message: messageOf(error) }
  }
  return { kind: "unknown", status: 500, message: messageOf(error) }
}

/**
 * 认「请求体不是合法 JSON」。
 *
 * **实测的坑**：Elysia 的 `onError` 对**任何**未分类的 handler 异常都给
 * `code: undefined` —— 普通 `throw new Error("boom")` 与 JSON 解析失败在
 * `code` 上完全同形（实测 `Error` / `SyntaxError` / `TypeError` 三者都是
 * `code: undefined`）。所以不能按 `code` 或按 `instanceof SyntaxError` 判：
 * 处理器自己 `throw new SyntaxError(...)` 会被误判成「请求体坏了」，
 * 一个真正的程序缺陷就变成了用户侧 400。
 *
 * 唯一可靠的判据是 Elysia 自己拼的那句前缀（`JSON Parse error: …`，
 * 来自 `Bun` / `JSON.parse` 的解析器包装）。它有版本漂移风险，所以
 * `tests/route-app.test.ts` 用真实坏请求体钉住这条 —— 升级 Elysia 后
 * 这条用例先红，而不是线上先发现。
 */
function isBodyParseFailure(error: unknown): boolean {
  return error instanceof SyntaxError && error.message.startsWith("JSON Parse error")
}

/**
 * 取错误上的业务码；没有就是 `undefined`。
 *
 * 只认 {@link ROUTE_BUSINESS_CODE} 符号 —— `system-api` 的 `LegacyBusinessError`
 * 是唯一会打这个标记的类型，于是「认出业务码」的判据只有一处，
 * 不会与「碰巧带 `code` 字段的第三方错误」混淆。
 */
function businessCodeOf(error: unknown): number | undefined {
  if (error === null || error === undefined) return undefined
  const value = (error as Record<symbol, unknown>)[ROUTE_BUSINESS_CODE]
  return typeof value === "number" ? value : undefined
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * 认一个「路由没命中」的响应。
 *
 * Elysia 的默认 404 是**纯文本** `NOT_FOUND`（不是 JSON 信封），据此判定。
 * 同时接受 `status === 404` 的自定义 notFound handler：它给出的若是真实业务
 * 404（处理器里 `set.status = 404` 返回信封），`content-type` 是 JSON，
 * 不会走进这里。
 */
function isNotFound(response: Response, text: string): boolean {
  if (response.status !== 404) return false
  const contentType = response.headers.get("content-type") ?? ""
  return !contentType.includes("json") && text.trim() === "NOT_FOUND"
}

function errorPayloadOfPayload(payload: unknown): RouteErrorPayload | undefined {
  if (payload === null || typeof payload !== "object") return undefined
  const candidate = (payload as Record<string, unknown>)[ROUTE_ERROR_MARK]
  if (candidate === null || typeof candidate !== "object") return undefined
  const { kind, message } = candidate as Record<string, unknown>
  // 数字判据一律走 `jsonNumberValue()`：载荷是**线上原文解析回来的**，`status` 与
  // `businessCode` 可能还是 `{ rawJSON: "404" }` 标记（见 `parseJsonTextPreservingNumbers`）。
  // 直接 `typeof === "number"` 会让整条错误信封认不出来 —— 症状是错误体被当成普通
  // 返回、`NOT_HANDLED` 变成一次 200，而用例里手工传 `{status: 404}` 的那条仍然绿。
  const status = jsonNumberValue((candidate as Record<string, unknown>).status)
  const businessCode = jsonNumberValue((candidate as Record<string, unknown>).businessCode)
  if (typeof kind !== "string" || status === undefined || typeof message !== "string") {
    return undefined
  }
  return businessCode === undefined
    ? { kind, status, message }
    : { kind, status, message, businessCode }
}

/**
 * 造一个仅用于**路由匹配**的绝对 URL。
 *
 * 为什么不用原始 `request.url`：它含 `API_PREFIX`（`/admin-api/...`），而本层的
 * Elysia 实例只带 `routeKey` 前缀。把前缀剥掉的责任在适配器，这里只拿到已剥好的
 * `path`，所以 origin 是什么都无所谓。
 *
 * 为什么不能用 `http://x`：Elysia 内部有 `url.indexOf("/", 11)` 的取路径逻辑，
 * 要求 origin 至少 11 字符（实测 `http://abcd` 起才稳定命中，`http://x` 全部 404）。
 * `http://localhost` 是安全值，也多花不了几个字节。
 *
 * 与原始请求共用同一份 `query`（适配器已解析），不重复解析，也不会因为
 * `+` / `%20` 的差异让两次解析给出不同结果。
 */
function urlOf(path: string, search: string): string {
  return `http://localhost${path}${search.length === 0 ? "" : `?${search}`}`
}

/**
 * 取请求 URL 里那段**未解码**的查询串。
 *
 * 为什么不能用 `new URL(...).searchParams.toString()`：那会重新编码，`+` 与
 * 空格互转、重复键顺序可能变化。旧协议对重复键有可观察语义（见 `handle` 的注释），
 * 转发一份被重新编码的串等于悄悄改掉客户端发来的东西。
 */
export function rawSearchOf(request: Request): string | undefined {
  const url = request.url
  const index = url.indexOf("?")
  return index === -1 ? undefined : url.slice(index + 1)
}

/** 前缀必须是绝对路径，否则 Elysia 的 `prefix` 语义会拼出 `//x`。 */
export function assertRouteKey(routeKey: string): void {
  if (!routeKey.startsWith("/") || routeKey.length < 2) {
    throw new Error(`platform-http: routeKey 必须是以 / 开头的非空绝对路径，实际为 "${routeKey}"`)
  }
}

/**
 * 复刻 Ktor `call.receive<T>()` 的请求体接收判据。
 *
 * 这是**两条**互不相同的旧协议路径之一，另一条是 {@link receiveTextBody}。
 * 两者不能合并，也不能「先用宽容的、失败再退回严格的」—— 它们对同一个请求
 * 给出不同结果（`text/plain` + 合法 JSON：这条 400，那条 200）。
 *
 * 判据（182 实测，`change-parent` / `move` / `metadata/sync` 三个端点同结果）：
 *
 * | 提交 | 结果 |
 * | --- | --- |
 * | `application/json` + 对象体 | 接受 |
 * | `application/json;charset=UTF-8` / `APPLICATION/JSON` | 接受（参数段与大小写都容忍） |
 * | 不带 `Content-Type` | **400** |
 * | `text/plain` / `text/json` / `application/vnd.api+json` / `x-www-form-urlencoded` | **400** |
 * | 空体 / 全空白 / 截断 JSON / 尾随垃圾 | **400** |
 * | 字面量 `null` / `[]` / `123` / `"str"` / `true` | **400** |
 *
 * 「`+json` 后缀也算 JSON」这条 RFC 6839 的宽容**不要**加：Ktor 没有它，
 * 加了会让一条 JVM 上 400 的请求在 TS 上 200 —— 而这类分叉只在切后端那天暴露。
 *
 * 失败文案**只有一句**（`PlatformWeb.kt` 的 `respondRequestBodyError()`），
 * 不是 `JSON 格式非法` / `请求必须是 JSON 对象` —— 那两句属于
 * `RuntimeCrudController` 里 `receiveText()` + 手写 `readTree` 的另一条路径。
 */
export function receiveJsonBody(
  raw: string,
  contentType: string | null,
  parse: (text: string) => unknown = parseJsonPreservingIntegers,
): Readonly<Record<string, unknown>> {
  if (!isJsonContentType(contentType)) {
    throw bodyShapeError()
  }
  if (raw.trim().length === 0) {
    throw bodyShapeError()
  }
  let value: unknown
  try {
    value = parse(raw)
  } catch {
    throw bodyShapeError()
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw bodyShapeError()
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * 复刻 Ktor `call.receiveText()` + 手写 `readValue` 的接收判据。
 *
 * 与 {@link receiveJsonBody} **三条**相反（182 实测，`list-by-condition` 端点）：
 *
 * - **不看** `Content-Type`（`text/plain` 与完全不带都能正常读）；
 * - 空体 / 全空白 → 视为「不带条件」，**不是**错误；
 * - 字面量 `null` → 同样「不带条件」。
 *
 * 但**不对象**仍是错误，且文案与严格那条不同：
 * `[]` / `123` / `"str"` / `true` → `请求必须是 JSON 对象`；
 * 坏 JSON（尾随垃圾、截断）→ `JSON 格式非法`。
 *
 * 这三条各自都能在 Kotlin 源码里逐字对上（`RuntimeCrudController` 与各控制器里的
 * `receiveText()` 分支），不要因为「都是读 JSON」就合成一个函数。
 */
export function receiveTextBody(raw: string): Readonly<Record<string, unknown>> {
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed === "null") {
    return {}
  }
  let value: unknown
  try {
    value = parseJsonPreservingIntegers(trimmed)
  } catch {
    throw platformValidationError("JSON 格式非法")
  }
  if (value === null) {
    return {}
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw platformValidationError("请求必须是 JSON 对象")
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * 旧协议**写端点**的请求体判据：`call.receiveCrudEntity<T>()`。
 *
 * 与 {@link receiveTextBody}（宽容读）的区别只有两条：
 *
 * - 空体 / 全空白 → **400**（宽容读给 `{}`）；
 * - `null` / 非对象 → **400**（宽容读折 `{}`）。
 *
 * 与 {@link receiveJsonBody} 的区别：**不看 `Content-Type`**（`text/plain` 与完全
 * 不带头都能读）。三条通道各自对应一类端点，**不能合并**。
 */
export function receiveCrudWriteBody(raw: string): Readonly<Record<string, unknown>> {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    throw bodyShapeError()
  }
  let value: unknown
  try {
    value = parseJsonPreservingIntegers(trimmed)
  } catch {
    throw bodyShapeError()
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw bodyShapeError()
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * 旧宿主 `jsonObjectBody()` 的判据（第三套，与上面两条都不同）。
 *
 * 三条通道各自对应一类端点，**不能合并**：
 *
 * | 通道 | Content-Type | 空体/空白 | 字面量 `null` | 非对象 |
 * | --- | --- | --- | --- | --- |
 * | {@link receiveJsonBody}（`receive<T>()`） | 必须正好 `application/json` | 400 一句固定文案 | 400 | 400 |
 * | {@link receiveTextBody}（`receiveText()`+`readTree`） | **不看** | `{}` | `{}` | `请求必须是 JSON 对象` |
 * | `receiveObjectBody`（本条） | **不看** | `请求必须是 JSON 对象` | `请求必须是 JSON 对象` | `请求必须是 JSON 对象` |
 *
 * ## 空体为什么也是「不是 JSON 对象」，而不是「格式非法」
 *
 * 修前这里对空体走的是 `JSON.parse("")` 的失败分支，于是文案是 `JSON 格式非法`。
 * 实测（`:48099`，`POST /runtime-crud/simulator/create`，6 种空体 × 5 种 Content-Type
 * 全 30 格一致）JVM 回的是 **`400 请求必须是 JSON 对象`**：
 *
 * | 提交 | JVM | 修前 TS |
 * | --- | --- | --- |
 * | 不带体 / `""` / `"   "` / `"\n\t"` | `请求必须是 JSON 对象` | `JSON 格式非法` |
 * | `null` | `请求必须是 JSON 对象` | 同 |
 * | `{oops` / 截断 / 尾随垃圾 | `JSON 格式非法` | 同 |
 *
 * 成因在旧宿主那一层：`jsonObjectBody()` 是 `call.receiveText()` + Jackson 的
 * `readTree`，**空文本不是解析失败** —— `readTree("")` 给出 `MissingNode`，随后
 * `instanceof ObjectNode` 判假，落到「不是对象」那一支。只有「有内容但读不成
 * JSON」才抛 `JsonProcessingException` → `JSON 格式非法`。
 *
 * 两句话的分界因此不是「有没有解析成功」，而是**「解析器有没有拿到任何 token」**：
 * 一个 token 都没有 → 不是对象；有 token 但不是对象 → 不是对象；token 之间语法错
 * → 格式非法。字面量 `null` 也落在第一档（它是 `NullNode`，同样不是 `ObjectNode`），
 * 这与 {@link receiveTextBody} 把它折成 `{}` **不同** —— 那条通道是 Kotlin 手写的
 * `if (text.isBlank() || text == "null") emptyMap()`，本通道没有这一段。
 *
 * `Content-Type` 完全不参与判定（旧宿主这条不看头）。
 */
export function receiveObjectBody(raw: string): Readonly<Record<string, unknown>> {
  // 先判「解析器有没有拿到 token」：空白体与字面量 `null` 都是这一档。
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    throw platformValidationError("请求必须是 JSON 对象")
  }
  let value: unknown
  try {
    // **保真解析**（不是 `JSON.parse`）：形状与朴素解析完全一致（19 位整数仍是
    // 舍过的 `number`），原文记在旁表里 —— 于是 `jsonb` 列落库时
    // `stringifyJsonPreservingIntegers()` 能把 `2121000000000000009` 逐字节写回去。
    // 用朴素解析的话，「请求里带 19 位编号」的字段（运行时 CRUD 的任何 JSON 列、
    // 关联对象的 `{id}`）在这一步就静默换了一个数，而响应看起来完全正常。
    value = parseJsonPreservingIntegers(trimmed)
  } catch {
    throw platformValidationError("JSON 格式非法")
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw platformValidationError("请求必须是 JSON 对象")
  }
  return value as Readonly<Record<string, unknown>>
}

/**
 * `PlatformWeb.kt` 的 `respondRequestBodyError()` 文案，逐字。
 *
 * 导出给 `system-api` 的适配器用：Ktor 把**三个**互不相关的坏输入都落到这同一个
 * `StatusPages` 分支 —— 请求体读不出来（`ContentTransformationException`）、
 * 请求体里没有合法的 JSON 对象（`BadRequestException`）、以及**路由/查询串的
 * 百分号编码解不开**（`RoutingResolveContext.parse()` 抛的 `URLDecodeException`
 * 被包成 `BadRequestException`）。三处共用一句话不是省事，是旧协议的事实。
 */
export const LEGACY_BODY_SHAPE_ERROR = "请求体缺失、格式错误或 Content-Type 不受支持"

function bodyShapeError(): Error {
  return platformValidationError(LEGACY_BODY_SHAPE_ERROR)
}

/**
 * 造一个 `platformError("validation", …)` 形状的错误。
 *
 * 不 import `@zjarlin/platform-http-contract/shared` 的工厂函数：那会让本文件与同一包的
 * `shared/` 之间出现一个只为一个函数存在的依赖；而 `isPlatformError` 判的是
 * **形状**（`kind` + `status`），构造出来与工厂产出等价，适配器无法区分也不需要区分。
 */
function platformValidationError(message: string): Error {
  return Object.assign(new Error(message), { kind: "validation", status: 400 })
}

/**
 * `Content-Type` 是不是 Ktor 认的 JSON：媒体类型必须**正好**是 `application/json`。
 *
 * 只容忍参数段（`; charset=...`）与大小写。缺省也拒 —— 脚本与探针很容易忘，
 * 两边在这件事上必须一致，否则会出现「本地通、线上 400」。
 */
function isJsonContentType(value: string | null): boolean {
  if (value === null) return false
  const mediaType = value.split(";")[0]?.trim().toLowerCase() ?? ""
  return mediaType === "application/json"
}

/**
 * 查询参数取值，语义对齐 `URLSearchParams.get()`。
 *
 * **实测的差异**：Elysia 把 query 解析成普通对象，重复键会变成**数组**
 * （`?a=1&a=2` → `{ a: ["1","2"] }`），而旧协议走
 * `new URL(request.url).searchParams.get("a")`，得到的是**第一个**值。
 * 直接 `query.a` 用会在重复键时把数组当字符串用（`String(["1","2"])` →
 * `"1,2"`），一条旧前端拼出来的请求就从「按第一个值过滤」变成「按拼接串过滤」，
 * 不报错、只是查不到数据。
 *
 * 空值语义也照旧：`?a` 与 `?a=` 都是空串（实测），不是 `undefined`；
 * 没传键才是 `undefined`。
 */
export function queryFirst(
  query: Readonly<Record<string, unknown>>,
  name: string,
): string | undefined {
  const value = query[name]
  if (value === undefined) return undefined
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    const first = value[0]
    return typeof first === "string" ? first : undefined
  }
  return undefined
}

/** `queryFirst` 的空串兜底版本：`?? ''` 是旧代码里最常见的用法。 */
export function queryText(query: Readonly<Record<string, unknown>>, name: string): string {
  return queryFirst(query, name) ?? ""
}

/**
 * 合并「实现推导出的路由」与「尚未实现的预留路由」。
 *
 * 冲突判定用**方法和路径都相同**：同一对 `(method, path)` 只能出现一次。
 * 实现了却又在 `reserved` 里列一遍是缺陷（说明有人改完没删预留项），
 * 当场抛而不是静默去重 —— 去重会让「预留项忘了删」永远不被发现。
 */
function mergeRoutes(
  implemented: readonly RouteSpec[],
  reserved: readonly RouteSpec[],
): readonly RouteSpec[] {
  const seen = new Set(implemented.map((route) => `${route.method} ${route.path}`))
  for (const route of reserved) {
    const key = `${route.method} ${route.path}`
    if (seen.has(key)) {
      throw new Error(
        `platform-http: 路由 ${key} 已实现，不能再列进 reserved（改完要删掉预留项）`,
      )
    }
    seen.add(key)
  }
  return [...implemented, ...reserved]
}

/**
 * 取已鉴权主体；没有就抛 401。
 *
 * 用在「路由层也要兜一次」的场景：适配器已经拦过，但功能包的用例会直接调
 * `HttpPlugin.handle`（不经过适配器），不能靠上游保证一定过了鉴权。
 * 文案与 `system-api` 的 `LEGACY_INVALID_TOKEN_MESSAGE` 一致
 * （`未登录或令牌已失效`）：旧协议（Kotlin）与已发布的前端产物都逐字比对过它。
 *
 * 但**前端不是按文案判断「该跳登录了」**：`ui-kit/config/axios` 与 `@zjarlin/http` 的
 * 401 处理判的是 `status === 401 || Number(code) === 401`，文案只进提示条。
 * 所以改这句话不会影响登录跳转，改**码**会 —— 这条注释早先写反了。
 */
export function requirePrincipalOf(
  context: RouteHttpContext,
): NonNullable<RouteHttpContext["principal"]> {
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw Object.assign(new Error("未登录或令牌已失效"), {
      kind: "authentication",
      status: 401,
    })
  }
  return principal
}

/**
 * 请求上的平台事实（原始方法 / 客户端地址）的**读取面**。
 *
 * 符号与读取函数的实现住在 `request-facts.ts`：本文件要 import `route-log.ts`
 * 装访问日志钩子，而日志要读这两位 —— 定义留在这里就成模块环。这里只做再导出，
 * 功能包的 import 路径不变。
 */
export {
  ROUTE_ORIGINAL_METHOD,
  ROUTE_CLIENT_IP,
  originalMethodOf,
  clientIpOf,
  isHeadRequest,
} from "./request-facts.ts"

/**
 * 把客户端的请求体**原字节**读出来（二进制端点用）。
 *
 * 这是**唯一**一次读到流的地方：文本通道不再自己 `request.text()`，而是由
 * {@link textOfBytes} 从这同一份字节解出（见 `defineHttpPlugin` 的 `handle()`）。
 * 两条通道同源之后，「同一 `routeKey` 下前一块读走了流、后一块读到空」那类
 * 装配顺序缺陷才不可能再出现。
 *
 * `GET` / `HEAD` 返回空数组：它们没有体，`arrayBuffer()` 也只会给空。
 *
 * 读失败返回空数组而不是抛：抛在这里会让一条「客户端没把体发完」的请求变成
 * 500 服务器内部错误，而它在任何实现下都该是 4xx。空体会在处理器里落到
 * 「文件内容不能为空」那一支（文本通道则落到「请求体缺失」，见 {@link textOfBytes}）。
 *
 * ## 全量进内存，这是**有意**的偏差
 *
 * Kotlin 侧把 multipart 分片落到临时文件再流式写对象存储（`FileUploadSupport.stageFile`），
 * 内存占用与文件大小无关。这里整个 body 进内存，上限就是 Kotlin 自己那条
 * `MAX_FILE_SIZE_BYTES = 2_147_483_647`（2 GiB-1），超过它回
 * `文件大小不能超过 2147483647 字节` —— 也就是说**接受的文件集合没有变化**，
 * 变的只是峰值内存。换来的是「不碰 Node 的临时目录」：路由层要能在没有
 * `node:fs` 的宿主里跑（浏览器验收夹具、WASM 形态），临时目录会让它直接不可移植。
 */
async function readRawBytes(request: Request): Promise<Uint8Array> {
  if (request.method === "GET" || request.method === "HEAD") return new Uint8Array(0)
  if (request.body === null) return new Uint8Array(0)
  try {
    return new Uint8Array(await request.arrayBuffer())
  } catch {
    return new Uint8Array(0)
  }
}

/**
 * 把原字节按 UTF-8 解成文本（{@link RAW_BODY} 通道的唯一来源）。
 *
 * 与 `request.text()` 等价：同一个 `TextDecoder("utf-8")`、同样把非法序列替换成
 * U+FFFD、同样吃掉 BOM。写成一个函数是为了让「文本通道只是字节通道的一种视图」
 * 这件事在代码里成立 —— 两处各写一次解码，迟早会有一处偷偷变成 `fatal: true`
 * 或者 `ignoreBOM: true`，而症状是「某条老接口对同一个请求体换了文案」。
 */
function textOfBytes(bytes: Uint8Array): string {
  if (bytes.length === 0) return ""
  try {
    return new TextDecoder("utf-8").decode(bytes)
  } catch {
    // `TextDecoder` 在非 fatal 模式下不会抛；留这条兜底只为让「读不出文本」
    // 退化成本改动之前的行为（空原文 → 处理器走「请求体缺失」那一支）。
    return ""
  }
}

/**
 * 造一条转发给 Elysia 的请求。
 *
 * ## 为什么转发出去的请求**不带 body**
 *
 * Elysia 的请求体解析是**强制**的：`parse: []` / `parse: false` / 自定义
 * `onParse` 都拦不住它（三条都实测过，空数组等于「用默认解析器」，自定义
 * `onParse` 的返回值仍然会被再解析一遍）。只要请求上带了 `application/json`
 * 的字节，坏 JSON 就会在**进入处理器之前**抛 `JSON Parse error`。
 *
 * 后果不是「多一次解析」，而是**错误文案被换掉了**：旧协议里
 * `PUT /system/area/move` 带 `not-json` 在 JVM 上是
 * `请求体缺失、格式错误或 Content-Type 不受支持`（`receive<T>()` 通道），
 * 而 Elysia 会先给出 `JSON 格式非法`（`receiveText()` 通道的文案）——
 * 两条路径的文案被一个基础设施细节串了线，前端按文案分支的地方就会误判。
 *
 * 所以这里的选择是：**一个字节都不给它**。原字节只挂在
 * {@link RAW_BODY} 符号上，处理器用 {@link receiveJsonBody} /
 * {@link receiveTextBody} 自己按所属路径的判据解析。
 *
 * 代价是 Elysia 的 `({ body })` 恒为 `undefined`。这是**故意的**：
 * 让它能取到值，就等于允许处理器绕过那两条判据、直接消费一个「被 Elysia
 * 按它自己的规则解析过」的值，而那个规则既不是 `receive<T>()` 也不是
 * `receiveText()`。
 *
 * ## 其余两件必须做对的事
 *
 * 1. **URL 只用 `routeKey` 相对路径**，origin 固定成 `http://localhost`
 *    （Elysia 内部 `url.indexOf("/", 11)` 的短 origin 陷阱，见 {@link urlOf}）。
 * 2. **请求头原样保留**（含 `Content-Type`）。处理器要按它复刻
 *    「`receive<T>()` 只认 `application/json`」那条判据，头丢了就判不了。
 *    `content-length` 删掉：它与实际 body 已经不符（body 是空的），留着
 *    会让 Bun 按头等一个永远不来的字节数。
 */
function forwardedRequest(
  url: string,
  source: Request,
  raw: string,
  context: RouteHttpContext,
  bytes: Uint8Array | undefined,
  originalMethod: string | undefined,
  clientIp: string | null | undefined,
): Request {
  const headers = new Headers(source.headers)
  // 正文走 `RAW_BODY` / `RAW_BYTES` 两条符号通道，转发出去的 `Request` **没有 body**，
  // 所以 `content-length` 一般要删掉：留着等于让一个空请求宣称自己有 N 字节，
  // Bun 会按头等一个永远不来的字节数。
  //
  // 唯一的例外是声明了 `rawBody` 的端点：那里 `content-length` **本身就是被校验的
  // 输入**（`/infra/file/upload-stream-with-id` 的 `文件大小与请求体长度不一致`
  // 就是拿它跟查询串的 `size` 比）。删掉它，那条判据永远不成立 —— 而 JVM 上
  // 它是 400 的一道真实分支（`/root/wt-probe/f12.py`）。实测（Bun 1.4.2）：给一个
  // 没有 body 的 `Request` 带 `content-length: 9`，`.arrayBuffer()` 仍是 0 字节，
  // 头原样可读，不会挂起。
  if (bytes === undefined) {
    headers.delete("content-length")
  }
  const forwarded = new Request(url, { method: source.method, headers })
  // 请求对象不被 Elysia 复制（实测 `ctx.request === 传入的那个`），所以挂在这里
  // 的符号处理器就能读到 —— 这是把「已鉴权上下文」与「原字节」带进 Elysia 的
  // 唯一通道：`app.handle(request, extra)` 的第二个参数不会出现在处理器里
  // （实测 `(ctx) => Object.keys(ctx)` 里没有它）。
  const carrier = forwarded as unknown as Record<symbol, unknown>
  carrier[ROUTE_CONTEXT] = context
  carrier[RAW_BODY] = raw
  // 只有声明了 `rawBody: true` 的端点才有字节：其余端点传 `undefined`，处理器拿到
  // `undefined` 就知道「这条路由不该读字节」—— 给空数组会让「忘了声明」静默变成
  // 「上传了一个 0 字节文件」。
  carrier[RAW_BYTES] = bytes
  carrier[ROUTE_ORIGINAL_METHOD] = originalMethod
  // 客户端地址：只在**给了**的时候挂（`undefined` = 这条通道没接，见
  // `HttpPluginRequest.clientIp` 的说明）。显式 `null` 也挂，行为上等价于不挂，
  // 但让「问了没有」与「没问」在调试时能分开看。
  if (clientIp !== undefined) {
    carrier[ROUTE_CLIENT_IP] = clientIp
  }
  return forwarded
}


/**
 * Kotlin `Controller` 契约在 TypeScript 侧的对应物。
 *
 * Kotlin 那边的形状是：
 *
 * ```kotlin
 * interface Controller {
 *     val routeKey: String
 *     fun Route.install(route: Route)
 * }
 * ```
 *
 * 每个 `Controller` 用 Koin `@Single` 注册，宿主启动时把整批实现装进路由树。
 * 这里做同样的事，只换两个平台名词：
 *
 * | Kotlin | 这里 |
 * | --- | --- |
 * | `@Single` (Koin) | `@Single(ApiController)`（`@zjarlin/cordis-ext/backend`） |
 * | `Controller.routeKey` | {@link ApiController.routeKey} |
 * | `fun Route.install(route: Route)` | {@link ApiController.routeApp} |
 * | 宿主遍历 `getAll<Controller>()` | `root.di.getAll(ApiController)` |
 *
 * ## 为什么是抽象类而不是 `interface`
 *
 * `@Single(Token)` 的 token 必须有**运行时值**：`interface` 在编译后被完全擦除，
 * `@Single(HttpPlugin)` 会直接抛 `ReferenceError: HttpPlugin is not defined`（实测）。
 * 抽象类既是类型又是值，还允许 `getAll()` 拿到「全部 Controller」这个目录。
 *
 * ## 为什么 Controller 自己持有 `routeApp` 而不是提供 `install()`
 *
 * Elysia 的 `defineHttpPlugin` 已经把「路由表从实现反查」这件事做掉了（`app.routes`），
 * 再让 Controller 去碰 `new Elysia()` 就会把 Elysia 泄漏进每个功能包。
 * Controller 只声明「我的路由长这样」，装配、信封、404/405 判定留在适配器里 ——
 * 这与 Kotlin 侧 `Controller.install(route)` 里只写 `route { get { … } }` 是同一条边界。
 *
 * ## 实现要点（实测踩过的三条）
 *
 * 1. **构造函数必须逐个 `@inject(Token)`**：功能包的 tsconfig 不开
 *    `emitDecoratorMetadata`（Bun 按进程级 tsconfig 决定，包级设置无效），
 *    省略 `@inject` 的隐式注入会报
 *    `Found unexpected missing metadata on type "X"`。
 * 2. **字段初始化器里不要立即读注入字段**：`super()` → 字段初始化 → 参数属性赋值，
 *    所以 `readonly x = this.service.foo()` 拿到的是 `undefined`。写在方法体或
 *    `defineHttpPlugin` 的 handler 闭包里（请求期求值）才是对的。
 * 3. **一个契约一个 token，不复用页面的 `XxxService`**：前端 HTTP 适配器也用
 *    `@Single(XxxService)`，后端实现再绑同一个 token 会让 `get()` 报
 *    `Ambiguous bindings`，而 `getAll()` 只是静默回两个（失败点离得很远）。
 *    后端侧契约单独声明（`XxxQueryService` 之类），页面契约只给前端适配器。
 */
export abstract class ApiController {
  /**
   * 接口基址，与 Kotlin `Controller.routeKey` 逐字一致（`/system/post`）。
   *
   * 适配器按它做最长前缀匹配，所以嵌套路由（`/system/menu` 与
   * `/system/menu/metadata`）不会互相吃掉。
   */
  abstract readonly routeKey: string

  /**
   * 本 Controller 的完整路由。
   *
   * 用 `defineHttpPlugin(this.routeKey, …)` 构造；端点表由 `app.routes` 反查，
   * 不需要另写一份声明。
   *
   * ## 为什么允许 `undefined`
   *
   * 「一装了包就挂上」的前提是 Controller 的依赖**一定**能解析。但有一类 Controller
   * 的依赖是宿主**可选**端口（`/system/database-connection` 要的那个
   * `ConnectionSettingsService` 只在服务端入口存在，契约夹具与浏览器形态都没有）。
   * 让它 `throw` 会把整个 `getAll()` 打死 —— 一条可选端点的缺失不该让其余
   * 十六个 Controller 一起消失。
   *
   * 所以语义定成「本 Controller 这次不贡献路由」：`undefined` 由 {@link routeAppsOf}
   * 过滤掉，其余 Controller 照常装载。**不要**用空 `defineHttpPlugin` 冒充「没挂」——
   * 那会注册出一个空 routeKey，让 `matchRoute` 的前缀匹配把相邻路径吃掉。
   */
  /**
   * 本 Controller 的单条路由（`defineHttpPlugin(this.routeKey, …)` 的产物）。
   *
   * ## 为什么必须是 `abstract` —— 不能是带初始值的字段，也不能是访问器
   *
   * | 基类写法 | 子类 `get routeApp()` | 运行时自有属性 | 子类字段写法的 `tsc` |
   * | --- | --- | --- | --- |
   * | `readonly routeApp = undefined` | **被遮住 → `undefined`** | `true` | 通过 |
   * | `get routeApp() { return undefined }` | 正常 | `false` | **TS2610** |
   * | `abstract readonly routeApp` | 正常 | `false` | 通过 |
   *
   * 第一种最危险：带初始值的字段会在**每个实例**上定义自有属性，自有属性遮住
   * 原型链上的 getter。`DatabaseSettingsController` 恰恰必须是 getter（它的 Service
   * 挂着**可选**宿主端口，`cordis-ext` 会在端口绑上之前 eager 实例化它，构造期赋值
   * 会永久固化成 `undefined`），于是那个端点静默 404，而构建全绿、日志干净 ——
   * 2026-11-29 就是靠一条宿主契约用例才发现。
   *
   * 第二种在类型上把 `routeApp` 定成访问器，而四十四处子类写的是字段，全部 TS2610。
   *
   * `abstract` 是唯一同时满足三边的写法：不在实例上留任何自有属性（getter 生效）、
   * 类型上是属性（字段写法通过）、且**不发射代码**。
   *
   * ## 只想贡献多条基址的 Controller 要写一行
   *
   * `abstract` 要求实现，所以只声明 {@link routeApps} 的类需要补
   * `override readonly routeApp = undefined`。这一行的代价换来的是「getter 一定生效」，
   * 权衡见上面的表。
   */
  /**
   * 本 Controller 的路由插件。
   *
   * 新代码返回 `createRoutePlugin()` 的 Elysia 实例。`HttpPlugin` 只留给还没迁完的测试夹具；
   * 生产宿主拒绝它。
   */
  abstract readonly routeApp: HttpPlugin<RouteHttpContext> | AnyElysia | undefined

  /**
   * 本 Controller 贡献的**全部**路由模块（多基址）。
   *
   * ## 为什么需要它，而不是「一个基址一个 Controller 类」
   *
   * {@link routeKey} 是**单值**的，于是「一个能力横跨 18 个基址」在旧形状下只能
   * 写成 18 个薄壳类 —— 每个类一行 `this.routeApp = routes.xxxHttpPlugin`，没有任何
   * 逻辑，只为了让 `routeKey` 说得通。`system-message` 的四条基址、`iot-assembly`
   * 的四条基址都吃过这个形态；到「契约驱动的通用 CRUD」要覆盖 18 个基址时，
   * 18 个壳类就成了纯粹的噪音，而且每加一个模块就要加一个类 + 改一次 `CONTROLLERS`。
   *
   * ## 与 {@link routeApp} 的关系（缺省不是「另一个别名」）
   *
   * - 只实现 `routeApp`：老形状，行为逐字不变；
   * - 只实现 `routeApps`：本 Controller 贡献多条基址，`routeKey` 只作诊断标识；
   * - 两个都实现：**并集**（`routeApp` 在前），便于渐进改造。
   *
   * 两条都省略 = 「本 Controller 这次不贡献路由」，由 {@link routeAppsOf} 跳过。
   *
   * ## 冲突判据不变
   *
   * 仍然是**端点**粒度（`METHOD path`），不是基址。基址共享是合法的，见
   * {@link routeAppsOf} 里的实测记录；多个 Controller 声明同一个端点在装配时抛错。
   */
  readonly routeApps?: readonly (HttpPlugin<RouteHttpContext> | AnyElysia)[]

  /**
   * 未实现但必须在路由表里的端点（Excel 导入导出这类）。
   *
   * 缺省为空：已实现的端点一律由 `routeApp` 反查，两边不会漂移。
   */
  readonly reserved: readonly RouteSpec[] = []
}

/**
 * 从一批 Controller 取路由模块。
 *
 * 宿主侧唯一该写的一行：
 *
 * ```ts
 * const modules = routeAppsOf(root.di.getAll(ApiController))
 * ```
 *
 * 这一行就是「装一个包 = 全部 Controller 自动挂上」的落点：宿主不认识任何功能包名，
 * 只问容器「有哪些 Controller」。谁 `@Single(ApiController)` 谁就在里面，
 * 装包（`package.json` 加依赖 + 包的 `./controllers` 出口）即生效。
 *
 * 为什么不直接 `map`：两件事要在一处消化。
 *
 * 1. **未激活的 Controller 要被跳过**（`routeApp === undefined`，见
 *    {@link ApiController.routeApp} 的说明）；
 * 2. **重复端点要响亮失败**（注意是端点，不是基址）。同一 `(方法, 路径)` 被两个
 *    Controller 声明时，适配器按最长前缀分发、两个都会被试到，于是「谁先返回
 *    `NOT_HANDLED`」决定了谁生效 —— 一个完全取决于 `getAll()` 顺序的静默行为，
 *    而 `getAll()` 的顺序取决于模块求值顺序（打包器可以改）。基址共享则是**合法**
 *    的（见下面 `routeAppsOf` 里的实测记录）。
 */
export type MountedRouteModule = HttpPlugin<RouteHttpContext> | AnyElysia

export function routeAppsOf(controllers: Iterable<ApiController>): readonly MountedRouteModule[] {
  /** routeKey → 已认领该基址的 Controller（用于报错文案）。 */
  const owners = new Map<string, ApiController>()
  /** `METHOD path` → 认领它的 Controller。**这才是真正的冲突判据**。 */
  const claimed = new Map<string, ApiController>()
  const apps: MountedRouteModule[] = []
  for (const controller of controllers) {
    // 基址可以共享，**端点**不行。
    //
    // 迁移前这里按 routeKey 去重，理由是「两个 Controller 认领同一基址时，谁先生效
    // 取决于 getAll() 顺序」。但那条推理对**端点**成立，对**基址**并不成立：
    // 旧适配器本来就是「同一前缀下多个模块
    // 按最长前缀逐个试、谁返回 NOT_HANDLED 就试下一个」，而端点表由 `app.routes`
    // 反查 —— 两组端点互不重叠时顺序无关紧要。
    //
    // 实测的需求方：`/iot/device` 同时被 `AssetController`（设备目录 CRUD）与
    // `AssemblyController`（`/assembly/**`）认领，Kotlin 侧也是两个 Controller
    // 挂在同一前缀下。按基址报错会逼出一堆假的「别名 Controller」，反而掩盖了
    // 真正危险的那种情况 —— 两条路由声明了**同一个 (方法, 路径)**。所以判据收到
    // 端点粒度：只有端点真的撞了才抛。
    const owner = owners.get(controller.routeKey)
    if (owner === undefined) owners.set(controller.routeKey, controller)
    // 单条 + 多条两种声明**并集**，`routeApp` 在前 —— 渐进改造时旧的那条仍然先装载，
    // 于是「改了一半」的 Controller 也有确定顺序。
    //
    // 这里不接受「同一个 HttpPlugin 实例在同一个 Controller 里被声明两次」：那会让
    // 下面的端点判据把它自己和自己撞上。`new Set` 按**实例身份**去重，正好表达
    // 「同一份路由不要装载两遍」。
    const contributed: readonly MountedRouteModule[] = controller.routeApps === undefined
      ? (controller.routeApp === undefined ? [] : [controller.routeApp])
      : (controller.routeApp === undefined
        ? controller.routeApps
        : [controller.routeApp, ...controller.routeApps])
    const unique = [...new Set(contributed)]
    if (unique.length === 0) continue
    for (const routeApp of unique) {
      for (const route of routeApp.routes) {
        const key = `${route.method} ${route.path}`
        const previous = claimed.get(key)
        if (previous !== undefined) {
          throw new Error(
            `同一个端点被两个 Controller 认领：${key}`
            + `（${previous.constructor.name} 与 ${controller.constructor.name}）。`
            + '适配器按最长前缀分发，两个都会被试到，于是「谁先返回 NOT_HANDLED」'
            + '决定了谁生效 —— 一个完全取决于 getAll() 顺序的静默行为。',
          )
        }
        claimed.set(key, controller)
      }
      apps.push(routeApp)
    }
  }
  return apps
}
