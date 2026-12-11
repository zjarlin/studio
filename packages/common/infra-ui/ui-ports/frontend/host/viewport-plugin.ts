import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { HOST_VIEWPORT } from '../../shared/viewport.ts'
import { createViewportMobile } from './viewport.ts'

/**
 * 宿主视口端口的**唯一**绑定。
 *
 * 以前这个端口只定义、不绑定：真实宿主里 `Descriptions` 读到的是模块兜底（恒 `false`），
 * 于是手机上的描述列表永远是横向两列 —— 而类型检查、构建、单测全绿。
 *
 * 绑定放在 ui-ports 自己这边，是「token 与宿主实现同包」的必然结果：
 * token 在本包的 `shared/viewport.ts`，消费者 `Descriptions` 在 `@zjarlin/ui-data-view`。
 * 换一个宿主不该再抄一遍 `matchMedia`。
 *
 * 两条清理都挂在插件 Fiber 上：容器绑定由 `bindInstance` 自己登记，媒体查询监听
 * 由 `effect` 登记 —— 卸载时一起回收，不留一个还在 `change` 上挂着回调的 `Ref`。
 */
@Single(CompiletimePlugin)
export class HostViewportCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'host/viewport',
    name: '宿主视口',
    description: '把当前视口的窄屏判据绑定为宿主端口（详情列表等按它切换排版）。'
  }

  /**
   * `provide`：本插件不依赖任何东西，但要早于任何页面渲染。
   *
   * 独立预览 / 截图夹具在 `applyCompiletimePlugins()` 之后立刻挂载组件树；
   * 更晚绑定会让首帧（甚至整份截图）拿到兜底值 `false`。
   */
  override readonly phase = 'provide' as const

  override apply(root: Context): void {
    const { mobile, dispose } = createViewportMobile()
    root.effect(() => () => dispose(), 'host:viewport.media')
    // 默认投影（`{ value }`）与 `frontend/types/cordis-host.d.ts` 的声明一致：
    // 业务侧的读法是 `ctx.get('host:viewport')!.value.mobile`。
    root.di.bindInstance(HOST_VIEWPORT, { mobile })
  }
}
