import { registerWorkspacePanel } from '@/components/DetailWorkspacePanel/registry'

for (const section of ['models', 'connections', 'behaviors', 'observations']) {
  registerWorkspacePanel(`iot.assembly.${section}`, () => import('./AssemblyWorkspace.vue'), { section })
}
