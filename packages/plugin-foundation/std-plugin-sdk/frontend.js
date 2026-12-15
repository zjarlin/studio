export { definePlugin } from './index.js'

function contribute(ctx, kind, item) {
  const layout = ctx.get('std:layout')
  if (!layout) throw new Error('缺少 std:layout 服务')
  ctx.effect(() => layout.register(kind, item))
}

export const registerPage = (ctx, page) => contribute(ctx, 'page', page)
export const registerSlot = (ctx, slot) => contribute(ctx, 'slot', slot)
