import { registerWorkspacePanel } from '@iot/components/DetailWorkspacePanel/registry'

// 每个页签都是同一套装配工作台（取数、保存、启用采集），只是渲染的 section 面板不同。
// 「components」在产品上是成套清单、在设备上是装配，共用组件勾选面板。
for (const section of [
  'models',
  'components',
  'connections',
  'points',
  'actions',
  'events',
  'observations',
  'history'
]) {
  registerWorkspacePanel(`iot.assembly.${section}`, () => import('./AssemblyWorkspace.vue'), {
    section
  })
}
