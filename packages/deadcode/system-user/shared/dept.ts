import type { PageQuery } from '@zjarlin/ui-foundation/types/api'

/** 部门树节点与编辑表单共用的线上形态。 */
export interface DeptVO {
  id: number
  name: string
  parentId: number
  status: number
  sort: number
  leaderUserId: number
  phone: string
  email: string
  createTime: Date
}

/** 部门资源的前端契约。 */
export abstract class DeptService {
  abstract getSimpleDeptList(): Promise<DeptVO[]>
  abstract getDeptList(params: Record<string, unknown>): Promise<DeptVO[]>
  abstract getDeptPage(params: PageQuery): Promise<DeptVO[]>
  abstract getDept(id: number): Promise<DeptVO>
  abstract createDept(data: DeptVO): Promise<unknown>
  abstract updateDept(data: DeptVO): Promise<unknown>
  abstract deleteDept(id: number): Promise<unknown>
  abstract deleteDeptList(ids: number[]): Promise<unknown>
}
