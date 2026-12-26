/**
 * 后端 HTTP 层：**只有 REST 的路由框架**（注册、分发、切面、日志、OpenAPI 投影）。
 *
 * 前端与契约测试都打同一条 REST 路由：线上经 `Bun.serve` 进
 * `app.handleRequest(Request)`，用例里用 `in-process-transport.ts` 直接调同一个
 * `app.handleRequest(Request)` —— 没有第二套协议，也没有第二份业务实现。
 *
 * ## 唯一入口
 *
 * 功能包写路由只用 `createRoutePlugin`；它产出 {@link Elysia 插件}，由宿主的
 * `官方 Elysia App` 的信封/鉴权/404-405 判定统一分发 —— 生产监听与
 * 契约测试用的是同一份实现。
 *
 * ## 三个包的分工（2026-12-07 拆分）
 *
 * | 包 | 负责 | 不认识 |
 * | --- | --- | --- |
 * | `@zjarlin/platform-http-contract` | 租户头名、成功码、信封错误语义、`HttpContext`、原样返回标记 | 路由、服务器、Node |
 * | `@zjarlin/platform-wire` | URL 百分号解码、multipart 解析、JSON 数字原文保真 | 路由、请求对象、租户 |
 * | 本包 | `createRoutePlugin`、切面、访问日志、OpenAPI 投影 | 具体协议编解码 |
 *
 * 本出口**只导出自己拥有的符号**：编解码已整包搬走，这里不再转发。功能包要用
 * multipart / Ktor 解码 / 数字保真时从 `@zjarlin/platform-wire/backend` 取，
 * 要用 `HttpContext` / `platformError` 时从 `@zjarlin/platform-http-contract/shared` 取。
 * 「从路由包顺手拿一个解码函数」这条路走不通，依赖方向才会在 import 上看得出来。
 */
export {
  ApiController,
  LEGACY_BODY_SHAPE_ERROR,
  rawSearchOf,
  routeAppsOf,
  routeSpecsOf,
  defineHttpPlugin,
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
  receiveCrudWriteBody,
  ROUTE_CONTEXT,
  ROUTE_ERROR_MARK,
  type RawRouteResponse,
  type HttpPlugin,
  type HttpPluginRequest,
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
export {
  createRoutePlugin,
  requestHttpContext,
  type ElysiaPlugin,
  type RoutePluginApp,
  type RoutePluginOptions,
} from "./route-plugin.ts"
export {
  createApiApp,
  type ApiApp,
  type ApiAppOptions,
} from "./app.ts"
export {
  attachClientIp,
  createComposedApp,
  elysiaPluginsOf,
  type ComposedApp,
  type ComposedAppOptions,
  type ComposedContextSource,
} from "./composed-app.ts"
/**
 * Spring Web 风格注解：`@Controller` 类 → 一组 Elysia 路由。
 *
 * `installControllers(app, controllers)` 把实例注册到 `createRoutePlugin` 建出的
 * 那个实例上；没有独立路由表，切面、日志、`app.routes` 与手写路由完全同一条链。
 */
export {
  Controller,
  RestController,
  RequestMapping,
  GetMapping,
  PostMapping,
  PutMapping,
  DeleteMapping,
  PatchMapping,
  PathVariable,
  RequestParam,
  RequestBody,
  RequestHeader,
  Request,
  ResponseStatus,
  RequestFile,
  RequestForm,
  RawBody,
  RequestQuery,
  RequestUrl,
  RequestContext,
  parameterBindingsOf,
  responseStatusOf,
  type MappingOptions,
  type MappingArgument,
  type ParameterBinding,
  type ParameterKind,
} from "./spring-decorators.ts"
export {
  installControllers,
  type InstalledController,
} from "./spring-controller.ts"
/**
 * SSE / 导入导出 / WebSocket：`@SseMapping`、`@UploadMapping`、`@DownloadMapping`、
 * `@Download`、`@WebSocketMapping`、`@WebSocketEvent`，以及 `sseResponse` /
 * `sseFromStream` / `file` / `fileResponse` 这些响应帮手。
 */
export {
  Download,
  DownloadMapping,
  SseMapping,
  UploadMapping,
  WebSocketEvent,
  WebSocketMapping,
  file,
  fileResponse,
  isFilePayload,
  sseFromStream,
  sseResponse,
  type FilePayload,
  type SseEmitter,
  type SseEventFrame,
} from "./spring-special.ts"
export {
  argumentOf,
  multipartBodyOf,
  requestBodyOf,
  type ArgumentSource,
  type BoundParameter,
  type MultipartFile,
} from "./spring-binding.ts"
export {
  controllerMetaOf,
  joinPrefix,
  mappingsOf,
  prototypesOf,
  registerController,
  registerMapping,
  type ControllerMeta,
  type MappingHook,
  type MappingMeta,
  type PathOrPaths,
} from "./spring-mapping.ts"
/**
 * Runtime 编程式路由：不用类、不用装饰器，手头有实例就能挂。
 *
 * `defineRuntimeRoutes(app)` 返回链式注册器（`get` / `post` / `sse` / `upload` /
 * `download` / `ws`），与 `@Controller` 那套走同一条 `createRoutePlugin` 链。
 */
export {
  defineRuntimeRoutes,
  objectBodyOf,
  type RouteDetail,
  type RouteDetailLike,
  type RouteHandlerContext,
  type RuntimeMultipartPart,
  type RuntimeRoutes,
  type RuntimeWebSocketHandlers,
} from "./runtime-routes.ts"
/**
 * 路由切面与「从流程上下文取登录态」。
 *
 * `createRoutePlugin` 已经自动装上「非匿名路由需要主体」这条切面，所以业务代码**不再**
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
 * 访问日志：`createRoutePlugin` 已经自动挂上，宿主只需要装一个**出口**。
 *
 * ```ts
 * // 宿主启动期（插件阶段）装一次；返回的句柄在关停时调用
 * const release = installRequestLog({ enabled: level !== 'error', log: (entry) => … })
 * ```
 *
 * 为什么出口是进程级的而不是 `createRoutePlugin` 的入参：`Elysia 插件` 在容器注入那一刻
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
 * 生产路径上**不需要**手动建帧（`Elysia 插件.handle` 已经建好了）。这两个只在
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
