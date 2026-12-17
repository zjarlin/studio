export { definePlugin } from './index.js'

export function db(ctx) {
  const database = ctx.get('std:db')
  if (!database) throw new Error('缺少 std:db 服务')
  return database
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

/** 读取低代码运行时服务；其他插件无需直接依赖低代码插件。 */
export function lowCodeService(ctx) {
  const service = ctx.get('std:lowcode')
  if (!service) throw new Error('缺少 std:lowcode 服务')
  return service
}
