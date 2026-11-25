import { registerWorkspacePanel, registerWorkspaceTool } from '@ui-kit/components/high-level/DetailWorkspacePanel/registry'

/**
 * 把装配工作台的页签与工具注册进详情页工作台 / 产品与设备页。
 *
 * 宿主只调用这一个函数（`@iot-assembly/views/iot/assembly/public`），不再知道
 * `iot.assembly.*` 有几个 section，也不直接 import 切片内部的 `register.ts`。
 *
 * 返回的清理函数必须交给 Cordis 的 `ctx.effect`：装配包是可装卸的市场条目，
 * 卸载后页签与工具都要消失，否则「产品与设备」会留着一排点开是空白的标签页。
 */
export function installAssemblyPanels() {
  const disposers: Array<() => void> = []
  // 每个页签都是同一套装配工作台（取数、保存、启用采集），只是渲染的 section 面板不同。
  // 「接入」把连接与点位合到同一个实例视角：组件再多只是实例列表多一行，不新增页签。
  for (const section of [
    'models',
    'components',
    'access',
    'actions',
    'events',
    'observations',
    'history'
  ]) {
    disposers.push(registerWorkspacePanel(`iot.assembly.${section}`, () => import('./AssemblyWorkspace.vue'), { section }))
  }
  // 组件库入口：从「产品与设备」页面搬到这里的工具栏注册表。
  // 排在 `order: 60`：产品栏头部左边是筛选器、右边是「新增产品」，
  // 工具按钮落在两者之间靠右，视觉上属于「产品栏自己的能力」。
  disposers.push(
    registerWorkspaceTool('iot.assembly.component-library', {
      title: '组件库',
      order: 60,
      loader: () => import('./authoring/ComponentLibraryTool.vue')
    })
  )
  return () => disposers.reverse().forEach((dispose) => dispose())
}
