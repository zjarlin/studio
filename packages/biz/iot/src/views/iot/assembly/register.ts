import { registerWorkspacePanel } from '@iot/components/DetailWorkspacePanel/registry'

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
