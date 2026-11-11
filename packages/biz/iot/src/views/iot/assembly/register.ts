import { registerWorkspacePanel } from '@iot/components/DetailWorkspacePanel/registry'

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
  registerWorkspacePanel(`iot.assembly.${section}`, () => import('./AssemblyWorkspace.vue'), {
    section
  })
}
