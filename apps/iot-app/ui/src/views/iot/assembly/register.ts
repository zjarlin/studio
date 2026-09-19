import { registerWorkspacePanel } from '@/components/DetailWorkspacePanel/registry'

for (const section of ['models', 'connections', 'behaviors', 'observations', 'simulation']) {
  registerWorkspacePanel(`iot.assembly.${section}`, () => import('./AssemblyWorkspace.vue'), { section })
}

registerWorkspacePanel('iot.simulator.server', () => import('../simulator/SimulatorWorkbench.vue'))
