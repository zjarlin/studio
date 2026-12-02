/**
 * 后端 HTTP 层：**只有 REST**。
 *
 * 前端与契约测试都打同一条 REST 路由：线上经 `Bun.serve` 进
 * `app.handleRequest(Request)`，用例里用 `in-process-transport.ts` 直接调同一个
 * `app.handleRequest(Request)` —— 没有第二套协议，也没有第二份业务实现。
 *
 * ## 唯一入口
 *
 * 功能包写路由只用 `defineRouteApp`；它产出 {@link RouteApp}，由宿主的
 * `LegacyHttpApplication` 的信封/鉴权/404-405 判定统一分发 —— 生产监听与
 * 契约测试用的是同一份实现。
 *
 * ## 为什么 multipart 解析器在这里
 *
 * 它是**协议**层的东西（RFC 7578 的形状 + Ktor `PartData` 的语义），不是某张表
 * 的业务判断。原先它住在 `@zjarlin/system-file-ui/backend`，第一份之外的第二个
 * 消费者（`/iot/opcua/certificates/upload`）出现时就必须下沉：让 `biz` 去依赖
 * `system-file` 只为拿一个解析函数，等于把「文件管理」这个业务模块变成协议依赖。
 *
 * 签名收 `(contentType, bytes)` 而不是 `Request`：正文挂在 {@link RAW_BYTES}
 * 符号上（转发的 `Request` 没有 body），所以调用方必须自己声明
 * `detail: { rawBody: true }` 再把 `rawBytes` 传进来。
 */
export {
  boundaryOf,
  isMultipartContentType,
  isMultipartFormData,
  MULTIPART_PROBE,
  parseMultipartBody,
  parseMultipartFormData,
  type MultipartPart,
} from "./multipart.ts"
export {
  decodeUtf8LikeJdk,
  KtorUrlDecodeException,
  ktorDecodeUrlPathPart,
  ktorDecodeUrlQueryComponent,
  parseKtorSearchParams,
} from "./url-codec.ts"
export {
  ApiController,
  LEGACY_BODY_SHAPE_ERROR,
  rawSearchOf,
  routeAppsOf,
  defineRouteApp,
  NOT_HANDLED,
  type AnyElysia,
  RAW_BODY,
  RAW_BYTES,
  ROUTE_BUSINESS_CODE,
  ROUTE_ERROR_HEADER,
  ROUTE_CLIENT_IP,
  ROUTE_ORIGINAL_METHOD,
  clientIpOf,
  originalMethodOf,
  isHeadRequest,
  receiveJsonBody,
  receiveObjectBody,
  receiveTextBody,
  ROUTE_CONTEXT,
  ROUTE_ERROR_MARK,
  type RawRouteResponse,
  type RouteApp,
  type RouteAppRequest,
  isRawRouteResponse,
  type RouteMeta,
  rawRouteResponse,
  queryFirst,
  queryText,
  requirePrincipalOf,
  type RouteHttpContext,
  type RouteInput,
  type RouteSpec,
} from "./route-app.ts"
/**
 * 路由切面与「从流程上下文取登录态」。
 *
 * `defineRouteApp` 已经自动装上「非匿名路由需要主体」这条切面，所以业务代码**不再**
 * 需要每条路由第一行写 `requirePrincipalOf(context)`。服务层需要身份时用
 * `requireCurrentPrincipal()` / `currentVisitTenantId()` **现取**，不必把
 * `HttpContext` 一路当形参传下去。
 *
 * `requirePrincipalOf(context)` 仍然导出：它是「手工判一次」的底层工具，契约用例
 * 与少数需要显式入参的场景还在用，但它不该再出现在功能包的路由处理器里。
 */
export {
  createRouteAuthAspect,
  createRouteAuthRegistry,
  currentHttpContext,
  currentRouteFrame,
  currentUserId,
  currentVisitTenantId,
  installRouteAuthAspect,
  requireCurrentPrincipal,
  resetRouteAuthAspect,
  ROUTE_AUTH_ASPECT_ID,
  ROUTE_AUTH_MESSAGE,
} from "./route-auth.ts"
export { AspectElysia, installRouteAspects, withCallFrame, type RouteAspectWiringOptions } from "./aspects.ts"
/**
 * 访问日志：`defineRouteApp` 已经自动挂上，宿主只需要装一个**出口**。
 *
 * ```ts
 * // 宿主启动期（插件阶段）装一次；返回的句柄在关停时调用
 * const release = installRequestLog({ enabled: level !== 'error', log: (entry) => … })
 * ```
 *
 * 为什么出口是进程级的而不是 `defineRouteApp` 的入参：`RouteApp` 在容器注入那一刻
 * 就建好了，而 `LOG_LEVEL` 要到插件阶段才解析完。按「注册时传快照」实现，症状是
 * 日志永远不打且没有报错。详见 `route-log.ts` 的文件头。
 *
 * `redact` / `summarizeBody` 单独导出：宿主的错误日志（不进路由的那些，例如启动期
 * 读库失败）也需要同一份脱敏判据，不该各写一遍。
 */
export {
  installRequestLog,
  logRejectedRequest,
  requestLogSink,
  resetRequestLog,
  type RejectedRequestLog,
  type RequestLogEntry,
  type RequestLogPhase,
  type RequestLogSink,
} from "./route-log.ts"
export {
  isJsonContentType,
  isSensitiveKey,
  isTextualContentType,
  LOGGED_HEADERS,
  loggedHeaders,
  REDACTED,
  redact,
  summarizeBody,
} from "./log-redaction.ts"
/**
 * 流程上下文的读写原语。
 *
 * 业务包不该自己再依赖 `@zjarlin/aspectt` 才能「建一帧」：那会让「本包用的是哪个
 * HTTP 层」分成两处声明。直接从本包取 —— 它保证同一份 `AsyncLocalStorage`。
 *
 * 生产路径上**不需要**手动建帧（`RouteApp.handle` 已经建好了）。这两个只在
 * 「单测直接调服务」与「定时任务要显式带一个身份」时用。
 */
export { currentCall, requireCall, runInCall, type CallFrame } from "@zjarlin/aspectt/http"

/**
 * 路由表 → OpenAPI 3.1（纯函数）。
 *
 * 放在**本包**而不是某个业务包：它只读 `RouteSpec`，而 `RouteSpec` 是这一层定义的；
 * 放到上层去，任何一次字段扩展都会让文档生成器变成「另一个需要同步的地方」。
 * 它也不读配置、不查库、不发请求 —— 宿主决定「什么时候发布、挂在哪个前缀」。
 */
export {
  openApiDocumentOf,
  openApiPathOf,
  openApiTextOf,
  pathParametersOf,
  type OpenApiDocument,
  type OpenApiDocumentOptions,
  type OpenApiInfo,
  type OpenApiOperation,
  type OpenApiSecurityScheme,
  type OpenApiServer,
} from "./openapi.ts"
