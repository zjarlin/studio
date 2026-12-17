import type { Context } from '@deepseek-ai/cordis'
import { createPageAgentService } from '@zjarlin/system-agent-ui/components/page-agent'

/** 给插件 SDK 的 `registerPageAgent` 与壳内 PageAgent 组件共用同一个注册表。 */
export default {
  name: 'page-agent',
  apply(ctx: Context) {
    ctx.provide('std:page-agent', createPageAgentService())
  },
}
