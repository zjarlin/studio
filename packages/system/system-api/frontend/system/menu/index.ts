import request from '@ui-kit/http'

export interface MenuVO {
  id: number
  name: string
  permission: string
  type: number
  sort: number
  parentId: number
  path: string
  icon: string
  component: string
  componentName?: string
  status: number
  visible: boolean
  keepAlive: boolean
  alwaysShow?: boolean
  createTime: Date
}

// 查询菜单（精简）列表
export const getSimpleMenusList = () => {
  return request.get({ url: '/system/menu/simple-list' })
}

// 查询菜单列表
export const getMenuList = (params) => {
  return request.get({ url: '/system/menu/list', params })
}

// 获取菜单详情
export const getMenu = (id: number) => {
  return request.get({ url: '/system/menu/get?id=' + id })
}

type MenuWrite = Omit<MenuVO, 'id' | 'createTime'>
type MenuUpdate = Pick<MenuVO, 'id'> & Partial<MenuWrite>

// 只提交菜单可编辑字段，防止列表子树、关联对象和展示字段进入实体保存。
const menuWriteData = (data: Partial<MenuWrite>) => {
  const fields = {
    name: data.name,
    permission: data.permission,
    type: data.type,
    sort: data.sort,
    parentId: data.parentId,
    path: data.path,
    icon: data.icon,
    component: data.component,
    componentName: data.componentName,
    status: data.status,
    visible: data.visible,
    keepAlive: data.keepAlive,
    alwaysShow: data.alwaysShow
  }
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

// 新增菜单
export const createMenu = (data: MenuVO) => {
  return request.post({ url: '/system/menu/create', data: menuWriteData(data) })
}

// 修改菜单
export const updateMenu = (data: MenuUpdate) => {
  return request.put({ url: '/system/menu/update', data: { id: data.id, ...menuWriteData(data) } })
}

// 删除菜单
export const deleteMenu = (id: number) => {
  return request.delete({ url: '/system/menu/delete?id=' + id })
}

export interface MenuMoveCommand {
  sourceId: number
  targetId: number
  dropType: 'before' | 'after' | 'inner'
}

export const moveMenu = (data: MenuMoveCommand) =>
  request.put<boolean>({ url: '/system/menu/move', data })

// 查询源码默认值是否存在，以及清除当前菜单的人工覆盖。
export const hasMenuDefaults = (id: number) =>
  request.get<boolean>({ url: '/system/menu/metadata/exists', params: { id } })

export const resetMenuDefaults = (id: number) =>
  request.put<boolean>({ url: '/system/menu/metadata/reset', params: { id } })
