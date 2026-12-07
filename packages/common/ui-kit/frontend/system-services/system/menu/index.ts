import type { SystemTransport } from '../../transport.ts'

/**
 * 视图（菜单）行的前端形态。
 *
 * `id` / `parentId` 是**编号的字符串形态**：`system_menu.id` 是 `BIGINT`，读接口
 * 一律按字符串下发，`el-tree` / `el-tree-select` 的 `node-key` 也按字符串比较。
 * 这两处仍接受 `number` 只是为了兼容历史调用点（种子夹具、测试里写小整数），
 * **新代码一律按字符串传**，不要在这里转回数字（19 位编号会丢末位）。
 *
 * 根节点的 `parentId` 有两个等价的写法：`null`（读接口的 `parent_id IS NULL`）
 * 与 `'0'`（表单里的「主类目」）。统一走 `menu-parent.mjs` 的 `resolveParentId()`。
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
  /**
   * **不在这里**：`visible` 是菜单启用的唯一字段（`system_menu.status` 已由迁移
   * `20261124.120000` 删除）。`visible = true` 是侧栏菜单，`false` 是详情页 ——
   * 能路由、能授权，只是不进侧栏。
   */
  visible: boolean
  keepAlive: boolean
  createTime: Date
}

// 查询菜单（精简）列表

// 查询菜单列表

// 获取菜单详情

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
    visible: data.visible,
    keepAlive: data.keepAlive
  }
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

// 新增菜单

// 修改菜单

// 删除菜单

export interface MenuMoveCommand {
  /** 编号的字符串形态（十进制）。后端按非空 `Long` 解析，前端不做数值转换。 */
  sourceId: number | string
  targetId: number | string
  dropType: 'before' | 'after' | 'inner'
}

/**
 * 精简形状（`/system/menu/simple-list`）：与后端 `MenuSimpleView` 对齐，只有
 * `id` / `name` / `parentId`（`parent` 仅在 `parentId` 有值时出现）。
 *
 * 三棵树（授权勾选、上级视图、租户套餐）都吃这个形状，所以声明成具名类型，
 * 让 `listToTree` 的返回元素有可比对的字段，而不是退化成 `any`。
 */
export interface MenuSimpleVO {
  id: string
  name: string
  parentId: string | null
  /** 裸外键值，不看父行在不在。 */
  parent?: string
}

/**
 * 「换个上级」的命令：侧栏右键的「移入分组」用它，视图管理的「上级视图」走的也是同一条。
 *
 * `parentId` 为 `0` / `null` / 缺省一律是**归根**（写 `parent_id = NULL`）——
 * 这和 `update` 里的 `parentId: 0` 方向相反：`update` 会真写 `parent_id = 0`。
 * 所以「移回主类目」必须走这里，不能用 update 拼一条只改 parentId 的请求。
 */
export interface MenuParentCommand {
  nodeId: number | string
  /** `'0'` / `0` / `null` / 缺省都是归根。 */
  parentId?: number | string | null
}

// 查询源码默认值是否存在，以及清除当前菜单的人工覆盖。

/**
 * createMenuApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createMenuApi(transport: SystemTransport) {
  const request = transport

  const getSimpleMenusList = (): Promise<MenuSimpleVO[]> => {
    return request.get<MenuSimpleVO[]>({ url: '/system/menu/simple-list' })
  }

  const getMenuList = (params: Record<string, unknown>) => {
    return request.get({ url: '/system/menu/list', params })
  }

  const getMenu = (id: number | string) => {
    return request.get({ url: '/system/menu/get?id=' + id })
  }

  // 入参是**部分**写入形状：新建时 `id` / `createTime` 由后端补，
  // 调用方（视图管理表单、侧栏「新建分组」）本来也拿不到它们。
  // 声明成完整 `MenuVO` 只会逼调用点写 `as never`，把真实约束藏进断言里。
  const createMenu = (data: Partial<MenuWrite>) => {
    return request.post({ url: '/system/menu/create', data: menuWriteData(data) })
  }

  const updateMenu = (data: MenuUpdate) => {
    return request.put({ url: '/system/menu/update', data: { id: data.id, ...menuWriteData(data) } })
  }

  const deleteMenu = (id: number | string) => {
    return request.delete({ url: '/system/menu/delete?id=' + id })
  }

  const moveMenu = (data: MenuMoveCommand) =>
    request.put<boolean>({ url: '/system/menu/move', data })

  // 成环校验在后端（`validateMenuParentChange`）：这里只发命令，不在前端重算一遍父链。
  const changeParent = (data: MenuParentCommand) =>
    request.put<boolean>({ url: '/system/menu/change-parent', data })

  const hasMenuDefaults = (id: number | string) =>
    request.get<boolean>({ url: '/system/menu/metadata/exists', params: { id } })

  const resetMenuDefaults = (id: number | string) =>
    request.put<boolean>({ url: '/system/menu/metadata/reset', params: { id } })

  return {
    getSimpleMenusList,
    getMenuList,
    getMenu,
    createMenu,
    updateMenu,
    deleteMenu,
    moveMenu,
    changeParent,
    hasMenuDefaults,
    resetMenuDefaults,
  }
}
