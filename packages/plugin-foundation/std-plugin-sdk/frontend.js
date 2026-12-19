export { definePlugin } from './index.js'

function contribute(ctx, kind, item) {
  const layout = ctx.get('std:layout')
  if (!layout) throw new Error('缺少 std:layout 服务')
  ctx.effect(() => layout.register(kind, item))
}

export const registerPage = (ctx, page) => contribute(ctx, 'page', page)
export const registerSlot = (ctx, slot) => contribute(ctx, 'slot', slot)

/**
 * 给当前页面注册页面助手能力：提示词、上下文与白名单工具。
 * `inject: ['std:page-agent']` 由插件自己声明，依赖就绪后 Cordis 才调用 apply。
 */
export function registerPageAgent(ctx, options) {
  const agent = ctx.get('std:page-agent')
  if (!agent) throw new Error('缺少 std:page-agent 服务')
  ctx.effect(() => agent.register(options))
}

/** 读取宿主 `std:auth` 服务。 */
export function auth(ctx) {
  const session = ctx.get('std:auth')
  if (!session) throw new Error('缺少 std:auth 服务')
  return session
}

/** 读取宿主 `std:permission` 中性权限能力。 */
export function permissionService(ctx) {
  const service = ctx.get('std:permission')
  if (!service) throw new Error('缺少 std:permission 服务')
  return service
}

/** 读取 `std:lowcode` 服务：插件只依赖 SDK 抽象，不直接依赖低代码插件实现。 */
export function lowCodeService(ctx) {
  const service = ctx.get('std:lowcode')
  if (!service) throw new Error('缺少 std:lowcode 服务')
  return service
}
