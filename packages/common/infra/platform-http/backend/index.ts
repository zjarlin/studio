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
  ApiController,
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
  type RouteSpec,
} from "./route-app.ts"
