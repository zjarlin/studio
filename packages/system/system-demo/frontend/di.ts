import type { Context } from '@deepseek-ai/cordis'
import { appConfig } from '@zjarlin/config-center/host'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { HOST_DEMO_TRANSPORT } from '@zjarlin/http/contract'
import { createDefaultMenus } from '@zjarlin/navigation/defaults.mjs'
import { catalog } from 'virtual:page-catalog'
import { createDemoTransport } from './model.mjs'

/** 系统演示数据只在 `demo` 数据模式生效，由请求策略按端口惰性取得。 */
@Single(CompiletimePlugin)
export class SystemDemoTransportPlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'system-demo/transport',
    name: '系统演示数据',
    description: '为演示模式提供系统管理页面的内存数据。',
    category: 'system'
  }

  override readonly phase = 'provide' as const

  override apply(root: Context): void {
    const transport = createDemoTransport({
      menus: createDefaultMenus(catalog),
      storage: localStorage,
      storageKey: `${appConfig.appId}:system-demo:v1`
    })
    root.di.bindInstance(HOST_DEMO_TRANSPORT, transport)
  }
}
