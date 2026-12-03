import {
  WorkspacePanelContribution,
  WorkspaceToolContribution
} from '@ui-kit/components/high-level/detail-workspace-panel/registry'
import type { Context } from '@deepseek-ai/cordis'
import type { Component } from 'vue'

/** 七个页签共用同一个组件，只是 `section` 不同。 */
class AssemblyPanelContribution extends WorkspacePanelContribution {
  readonly loader = () => import('./AssemblyWorkspace.vue')

  constructor(
    readonly id: string,
    readonly props: Record<string, unknown>
  ) {
    super()
  }
}

class ComponentLibraryToolContribution extends WorkspaceToolContribution {
  readonly id = 'iot.assembly.component-library'
  readonly title = '组件库'
  /**
   * 排在 `order: 60`：产品栏头部左边是筛选器、右边是「新增产品」，
   * 工具按钮落在两者之间靠右，视觉上属于「产品栏自己的能力」。
   */
  override readonly order = 60
  readonly loader = (): Promise<{ default: Component }> => import('./authoring/ComponentLibraryTool.vue')
}

/**
 * 把装配工作台的页签与工具贡献进详情页工作台 / 产品与设备页。
 *
 * 宿主只调用这一个函数（`@iot-assembly/views/iot/assembly/public`），不再知道
 * `iot.assembly.*` 有几个 section，也不直接 import 切片内部的文件。
 *
 * 贡献走 `ctx.di.contribute()`：装配包是可装卸的市场条目，绑定挂在它的 Fiber 上，
 * 卸载后页签与工具一起消失 —— 否则「产品与设备」会留着一排点开是空白的标签页。
 * 这个函数因此必须拿到**调用方**的 `ctx`，而不是自建一张表再交回清理函数。
 */
export function installAssemblyPanels(ctx: Context): void {
  // 每个页签都是同一套装配工作台（取数、保存、启用采集），只是渲染的 section 面板不同。
  // 「接入」把连接与点位合到同一个实例视角：组件再多只是实例列表多一行，不新增页签。
  //
  // `models` 仍然注册，但**详情页不再为它开页签**：能力来源（组件 / 本体模型 /
  // 私有能力）是同一件事，统一收进「组件」页分块呈现（`ComponentAssembly.vue`）。
  // 保留这条注册是因为注册表是公开契约 —— 其它宿主（或某个只想要模型库的页面）
  // 仍可以自己 `useWorkspacePanel('iot.assembly.models')` 挂出来；
  // 「本包提供哪些 section」与「默认详情页排哪几个页签」是两件事。
  for (const section of [
    'models',
    'components',
    'access',
    'actions',
    'events',
    'observations',
    'history'
  ]) {
    ctx.di.contribute(WorkspacePanelContribution, new AssemblyPanelContribution(`iot.assembly.${section}`, { section }))
  }
  ctx.di.contribute(WorkspaceToolContribution, new ComponentLibraryToolContribution())
}
