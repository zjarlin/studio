/**
 * 给不使用 compiletime/Inversify 装配的 Cordis 宿主（例如标准插件宿主）提供 DevTools 装载入口。
 *
 * 宿主在创建 Vue app 之前按本插件启动；`allowed` 由宿主自己的配置/会话判断，本包不猜宿主
 * 的权限服务名。Vite 侧仍需宿主开启 `vue({ features: { prodDevtools: true } })` 并挂
 * `@zjarlin/devtools/vite`，否则钩子拿不到组件树或没有客户端资源。
 */
import type { Context } from '@deepseek-ai/cordis'
import type { DevToolsEditorLink } from './runtime.ts'

export interface DevToolsPluginOptions {
  /** 返回 false 时不加载运行时依赖（权限/配置门控）；默认放行。 */
  allowed?: () => boolean
  initialVisible?: boolean
  editorLink?: DevToolsEditorLink | DevToolsEditorLink[]
  viteBase?: string
}

export function devToolsPlugin(options: DevToolsPluginOptions = {}) {
  return {
    name: 'devtools',
    async apply(ctx: Context): Promise<void> {
      if (options.allowed?.() === false) return
      const runtime = await import('./runtime.ts')
      const installed = await runtime.installDevTools({
        ...(options.initialVisible === undefined ? {} : { initialVisible: options.initialVisible }),
        ...(options.editorLink === undefined ? {} : { editorLink: options.editorLink }),
        ...(options.viteBase === undefined ? {} : { viteBase: options.viteBase }),
      })
      if (!installed) return
      // 插件页面拿不到本包内部实例，通过 Cordis 服务名使用同一份面板控制入口。
      ctx.provide('std:devtools', {
        open: () => runtime.openDevToolsPanel(),
        close: () => runtime.closeDevToolsPanel(),
        installed: () => runtime.isDevToolsInstalled(),
        visible: () => runtime.isDevToolsBarVisible(),
      })
    },
  }
}
