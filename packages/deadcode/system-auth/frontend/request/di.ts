import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import {
  HOST_REQUEST_CLIENT,
  HOST_REQUEST_CLIENT_NAME,
  type RequestClient
} from '@zjarlin/http/contract'

/**
 * 应用请求策略的唯一提供者。
 *
 * 绑定发生在 `provide` 阶段：配置中心的设置持久化实现在构造时就需要请求端口，
 * 晚一个阶段会直接抛「没有绑定」。策略层本体用动态 import 装载，避免没有宿主
 * Vite 虚拟模块的环境（单测、独立预览）在模块求值期就失败。
 */
@Single(CompiletimePlugin)
export class HostRequestCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'host/request',
    name: '请求客户端',
    description: '把带会话、租户和演示路由的请求策略绑定为宿主端口。'
  }

  override readonly phase = 'provide' as const

  override async apply(root: Context): Promise<void> {
    const { default: request } = await import('./client.ts')
    root.di.bindInstance(
      HOST_REQUEST_CLIENT,
      request as unknown as RequestClient,
      { cordisName: HOST_REQUEST_CLIENT_NAME }
    )
  }
}
