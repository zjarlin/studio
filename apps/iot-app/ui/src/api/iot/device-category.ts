import { getDeviceCategoryTree, moveDeviceCategory } from '@/api/equipment/equipmentClass'
import { getProjectSimpleList } from '@/api/equipment/project'
import type { EntityId } from '@/api/types'

interface LegacyTreeNode {
  id: EntityId
  name: string
  children?: LegacyTreeNode[]
}

export interface IotDeviceCategoryTreeNode {
  id: number | string
  rawId: EntityId
  projectId: EntityId
  name: string
  nodeType: 'PROJECT' | 'DEVICE_CATEGORY'
  children: IotDeviceCategoryTreeNode[]
}

export async function getIotDeviceCategoryTree(): Promise<IotDeviceCategoryTreeNode[]> {
  const [projects, categories] = await Promise.all([
    getProjectSimpleList() as Promise<LegacyTreeNode[]>,
    getDeviceCategoryTree() as Promise<LegacyTreeNode[]>
  ])
  return projects.map((project) => ({
    ...project,
    id: `project-${project.id}`,
    rawId: project.id,
    projectId: project.id,
    nodeType: 'PROJECT',
    children: categories
      .find((category) => category.name === project.name)
      ?.children?.map((category) => normalizeCategory(category, project.id)) ?? []
  }))
}

export const moveIotDeviceCategory = moveDeviceCategory

function normalizeCategory(category: LegacyTreeNode, projectId: EntityId): IotDeviceCategoryTreeNode {
  return {
    ...category,
    id: `project-${projectId}-category-${category.id}`,
    rawId: category.id,
    projectId,
    nodeType: 'DEVICE_CATEGORY',
    children: category.children?.map((child) => normalizeCategory(child, projectId)) ?? []
  }
}
