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
