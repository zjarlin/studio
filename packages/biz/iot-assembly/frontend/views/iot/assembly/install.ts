import { registerWorkspacePanel } from '@ui-kit/components/DetailWorkspacePanel/registry'

/**
 * 把装配工作台的各个页签注册进详情页工作台。
 *
 * 宿主只调用这一个函数（`@iot-assembly/views/iot/assembly/public`），不再知道
 * `iot.assembly.*` 有几个 section，也不直接 import 切片内部的 `register.ts`。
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
  return () => disposers.reverse().forEach((dispose) => dispose())
}
