/**
 * 迁移期兼容入口（2026-12-07 拆包）：`@zjarlin/platform-http/shared` → 新两包。
 *
 * 拆包把原来的 `platform-http/shared` 一分为二：
 *
 * - 身份与错误语义（`TENANT_HEADER` / `PLATFORM_SUCCESS_CODE` / `platformError` /
 *   `HttpContext` / 原样返回标记）→ `@zjarlin/platform-http-contract/shared`；
 * - 线协议编解码（Ktor URL 解码 / RFC 7578 multipart / JSON 数字保真）→
 *   `@zjarlin/platform-wire/shared`（数字保真，浏览器可用）与 `/backend`（服务端入站）。
 *
 * 这个文件**只做转发，不新增任何实现**，存在的唯一理由是让正在并行改动的调用点
 * （`iot-alert` 的租户隔离批次此刻还在同一个工作区里写它）不会因包名迁移而炸掉。
 *
 * ## 它不该被新代码使用
 *
 * `import { platformError } from '@zjarlin/platform-http/shared'` 会把「只想取一个错误
 * 工厂」的调用方重新绑到带 `elysia` 与 `json-kit` 的路由包上 —— 那正是本次拆包要消除
 * 的那条边。新代码按符号归属直接写新包名；浏览器侧**不要**登记这条路径
 * （`ui/tsconfig.json` 与 `ui/vite.config.ts` 只登记 `platform-http-contract`）。
 *
 * ## 删除条件
 *
 * `grep -rn '@zjarlin/platform-http/shared' studio ui backend-ts` 只剩本文件时删掉它，
 * 同时从 `package.json` 的 `exports` / `files` 摘掉 `./shared`。
 */
export {
  ANONYMOUS_CONTEXT,
  PLATFORM_ERROR_MESSAGES,
  PLATFORM_ERROR_STATUS,
  PLATFORM_SUCCESS_CODE,
  RAW_RESPONSE_MARK,
  TENANT_HEADER,
  VISIT_TENANT_HEADER,
  asRawResponse,
  hasAnyGrant,
  httpContext,
  isPlatformError,
  isRawRouteResponse,
  isSuccessCode,
  platformError,
  principal,
  rawResponse,
  rawRouteResponse,
  requirePrincipal,
  userIdOf,
  visitTenantIdOf,
  type HttpContext,
  type LoginPrincipal,
  type PlatformErrorKind,
  type PlatformErrorLike,
  type RawResponsePayload,
  type RawRouteResponse,
} from "@zjarlin/platform-http-contract/shared"
export {
  jacksonNumberText,
  javaDoubleText,
  jsonNumberValue,
  jsonTokenText,
  parseJsonPreservingNumbers,
  parseJsonTextPreservingNumbers,
} from "@zjarlin/platform-wire/shared"
export {
  copyIntegerText,
  exactIntegerTextAt,
  integerTextFidelityAvailable,
  jsonSourceFidelityAvailable,
  parseJsonPreservingIntegers,
  parseJsonWithNumberSources,
  stringifyJsonPreservingIntegers,
  type NumberSources,
} from "@zjarlin/json-kit/shared"
