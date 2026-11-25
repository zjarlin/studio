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
 */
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
