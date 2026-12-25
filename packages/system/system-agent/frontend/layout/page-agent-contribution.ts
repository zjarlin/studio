import { defineComponent, h } from 'vue'
import { Icon } from '@zjarlin/ui-icon/icon'
import type { Context } from '@deepseek-ai/cordis'
// `PageAgent` 走公开入口；注册表与 token 是**包内实现**，`./components/page-agent` 有意不导出它们
// （那是给宿主看的门面）。布局插件是同一个包内的兄弟模块，所以直接引 registry.ts —— 从 index.ts
// 取会变成 [MISSING_EXPORT]，而 tsc 看不出来（rollup 的静态导出校验比 TS 严格）。
import { PageAgent } from '../components/page-agent/index.ts'
import { createPageAgentRegistry, createPageAgentService, PAGE_AGENT_REGISTRY } from '../components/page-agent/registry.ts'
import { LayoutHeaderAgentContribution, type LayoutPlugin } from '@zjarlin/layout'

/**
 * 页面助手的顶栏贡献：**一个图标按钮 + 一份注册表**，都由本包负责。
 *
 * 分工是刻意的：
 * - **布局契约**（`@zjarlin/layout`，属于 `common`）只声明「顶栏有一个助手槽」，不 import 本包；
 * - **本包**（`system-agent`，属于 `system`）决定用什么组件、哪个图标、注册表怎么建。
 *
 * 这就是 `common` 不反向依赖 `system` 的落点：把「AI 能力」从壳里拿出去，壳只留槽位。
 * 未安装本包的宿主，`useAll(LayoutHeaderAgentContribution)` 为空，顶栏少一个图标，
 * 其余功能不受影响；已安装的宿主，图标与面板一起出现。
 *
 * 用 `ctx.di.contribute()` / `ctx.di.bindInstance()` 而不是 `@Single`：本插件是可装卸的
 * 市场条目，注册表与贡献都必须随它的 Fiber 回收 —— 卸载后顶栏不该留一个点了没反应的图标。
 */
class PageAgentHeaderContribution extends LayoutHeaderAgentContribution {
  readonly id = 'system-agent/page-assistant'
  readonly component = PageAgent
  readonly icon = defineComponent({ name: 'PageAgentIcon', setup: () => () => h(Icon, { icon: 'ep:chat-dot-round' }) })
  override readonly order = 200
}

/** 页面助手：注册表（单值端口）+ 顶栏入口（贡献点）。 */
const plugin: LayoutPlugin = {
  name: 'system-agent/layout',
  inject: ['di'],
  apply(ctx: Context) {
    // 注册表是页面里 `usePageAgent` 读的那个 token：绑进唯一容器，深层的页面才能注册工具
    // （不再要求「祖先组件恰好是壳」）。`providePageAgent()` 仍保留给无 Cordis 的夹具/探针。
    const registry = createPageAgentRegistry()
    ctx.di.bindInstance(PAGE_AGENT_REGISTRY, registry)
    ctx.di.contribute(LayoutHeaderAgentContribution, new PageAgentHeaderContribution())
    // 二进制/跨进程插件拿不到宿主容器里的 token，走 Cordis 服务名 `std:page-agent`
    // 注册同一份能力；`ctx.provide` 随本插件 Fiber 回收。
    ctx.provide('std:page-agent', createPageAgentService(registry))
  }
}

export default plugin
