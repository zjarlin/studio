/** 地区树节点。 */
export interface AreaTreeNode {
  id: number | string
  name: string
  children?: AreaTreeNode[]
  [key: string]: unknown
}

/** 地区资源的前端契约。 */
export abstract class AreaService {
  abstract getAreaTree(): Promise<AreaTreeNode[]>
  abstract getAreaByIp(ip: string): Promise<string>
}
