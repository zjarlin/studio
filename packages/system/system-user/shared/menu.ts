/**
 * 视图（菜单）行的前端形态。
 *
 * `id` / `parentId` 是编号的字符串形态。`number` 只用于兼容历史调用点，
 * 新代码一律按字符串传递，避免 19 位编号丢失末位。
 */
export interface MenuVO {
  id: number | string
  name: string
  permission: string
  type: number
  sort: number
  parentId?: number | string | null
  path: string
  icon: string
  component: string
  componentName?: string
  visible: boolean
  keepAlive: boolean
  createTime: Date
}

/** 菜单表单允许写入的字段。 */
export type MenuWriteForm = Omit<Partial<MenuVO>, 'createTime'>

/** 菜单拖放命令。 */
export interface MenuMoveCommand {
  sourceId: number | string
  targetId: number | string
  dropType: 'before' | 'after' | 'inner'
}

/** 精简菜单行，供三棵树共同使用。 */
export interface MenuSimpleVO {
  id: string
  name: string
  parentId: string | null
  parent?: string
}

/** 菜单换上级命令；`0`、`null` 与缺省都表示归根。 */
export interface MenuParentCommand {
  nodeId: number | string
  parentId?: number | string | null
}

/** 菜单资源的前端契约。 */
export abstract class MenuService {
  abstract getSimpleMenusList(): Promise<MenuSimpleVO[]>
  abstract getMenuList(params: Record<string, unknown>): Promise<MenuVO[]>
  abstract getMenu(id: number | string): Promise<MenuVO>
  abstract createMenu(data: MenuWriteForm): Promise<unknown>
  abstract updateMenu(data: MenuWriteForm & Pick<MenuVO, 'id'>): Promise<unknown>
  abstract deleteMenu(id: number | string): Promise<unknown>
  abstract moveMenu(data: MenuMoveCommand): Promise<boolean>
  abstract changeParent(data: MenuParentCommand): Promise<boolean>
  abstract hasMenuDefaults(id: number | string): Promise<boolean>
  abstract resetMenuDefaults(id: number | string): Promise<boolean>
}

/** 兼容既有页面命名的菜单表单模型。 */
export type MenuFormModel = MenuWriteForm
