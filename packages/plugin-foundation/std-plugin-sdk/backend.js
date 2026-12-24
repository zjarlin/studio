export { definePlugin } from './index.js'

export function db(ctx) {
  const database = ctx.get('std:db')
  if (!database) throw new Error('缺少 std:db 服务')
  return database
}

/** 取宿主给该插件准备的独立数据库；没配置返回 undefined。 */
export function pluginDb(ctx, pluginId) {
  const service = ctx.get('std:plugin-db')
  if (!service) return undefined
  return service.database(pluginId)
}

export function http(ctx, path, handler) {
  const server = ctx.get('std:http')
  if (!server) throw new Error('缺少 std:http 服务')
  ctx.effect(() => server.register(path, handler))
}

/** 注册服务端领域工具，供宿主 Pi 页面助手调用；随 Cordis Fiber 卸载回收。 */
export function registerAgentTool(ctx, tool) {
  const registry = ctx.get('std:agent-tools')
  if (!registry) throw new Error('缺少 std:agent-tools 服务')
  ctx.effect(() => registry.register(tool))
}

/** 当前插件向壳注册一个操作日志 tab，生命周期随 Cordis fiber 回收。 */
export function registerOperationLogSource(ctx, source) {
  const service = operationLogService(ctx)
  const owner = ctx.fiber?.name
  if (!owner) throw new Error('缺少插件标识，无法注册操作日志来源')
  ctx.effect(() => service.registerSource(owner, source))
}

/** 记录一次不能由 HTTP 写请求自动覆盖的领域写操作。 */
export function recordOperation(ctx, principal, entry, request) {
  const service = operationLogService(ctx)
  return service.record(ctx.fiber?.name ?? 'plugin', principal, entry, request)
}

/** 读取宿主提供的操作日志服务。 */
export function operationLogService(ctx) {
  const service = ctx.get('std:operation-log')
  if (!service) throw new Error('缺少 std:operation-log 服务')
  return service
}

/**
 * 插件写请求的操作名响应头。
 *
 * 壳记录插件的 HTTP 写请求时读取它：值是 `encodeURIComponent(操作名)`（例如
 * `%E4%BF%9D%E5%AD%98%E8%AE%BE%E5%A4%87`），`-` 表示插件已自行记录，壳不要重复记录。
 * 壳取走并解码后不会把该头返回给浏览器。
 * 这个值属于宿主与插件的线上契约，改动必须同步壳与已发布插件。
 */
export const OPERATION_LOG_HEADER = 'x-std-operation'

/** 操作名上限与宿主校验一致；超长名字被截断而不是整条日志丢失。 */
const OPERATION_LOG_ACTION_LIMIT = 160
export const OPERATION_LOG_SKIP = '-'

function withOperationHeader(response, value) {
  const headers = new Headers(response.headers)
  // HTTP 头只能放 ASCII；操作名可能含中文，统一按 encodeURIComponent 编码，壳解析时解码。
  headers.set(OPERATION_LOG_HEADER, encodeURIComponent(value))
  const body = [204, 205, 304].includes(response.status) ? null : response.body
  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}

/** 给写响应标注人类可读的操作名，壳据此写操作日志。 */
export function withOperationLog(response, action) {
  const text = String(action ?? '').trim().slice(0, OPERATION_LOG_ACTION_LIMIT)
  if (!text) throw new Error('操作名不能为空')
  return withOperationHeader(response, text)
}

/** 声明这次写请求已由插件自行记录（或只读），壳不再自动记录。 */
export function skipOperationLog(response) {
  return withOperationHeader(response, OPERATION_LOG_SKIP)
}
