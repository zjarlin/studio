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
