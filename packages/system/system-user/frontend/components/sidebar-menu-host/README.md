# 侧栏菜单快捷管理（装配点 `sidebar-menu-host`）

平台管理员可以在侧栏菜单项上右键「编辑菜单 / 新建同级菜单 / 新建子菜单 / 移入分组」，
也可以直接把菜单拖到同级条目的上半区或下半区排序，不必先绕到「系统管理 → 视图管理」找那一行。

目录名带 `host` 不是随手起的：这里放的是**接宿主的装配件**（表单、刷新回调、排序工厂），
通用弹层在 `@ui-kit/components/context-menu`。两边曾经同名 `sidebar-menu-admin`，
结果是「一份定位逻辑」看起来像「两份实现」，也让想复用弹层的人以为必须连带系统权限。
改名后从路径就能看出哪层是通用的、哪层要接宿主。

本目录是**装配与菜单域状态**，弹层交互在别处：

| 文件 | 职责 |
| --- | --- |
| `SidebarMenuAdminLayer.vue` | 把 `ContextMenu`、视图管理的 `MenuForm.vue` 与分组弹窗接在一起，对外暴露 `open(item, event)` |
| `useSidebarMenuAdmin.ts` | 菜单域状态：权限判定、命令键映射、`menuId` / `runtimeResource` 身份回读、保存后回调 |
| `SidebarMenuGroupDialog.vue` | 「移入分组」弹窗：挑目标目录，或顺手新建一个再把这条挂进去 |
| `useSidebarMenuGroup.ts` | 分组命令：系统菜单走 `change-parent`，运行期资源改 `definition.menu.parentPath` |
| `menu-group.mjs` | 纯规则（无 Vue / 无 IO）：分组地址校验、运行期资源定义改写，Node 侧可直接断言 |
| `useSidebarMenuSort.ts` | 拖拽排序能力工厂：`canDrag` / `canDrop` / `move`，接到 `NavigationMenu` |
| `types.ts` | 两个别名（`ContextMenuItem`、`MenuNodeData`）与带文案的 `SidebarMenuTarget`，不重新声明字段 |

## 三层分工

| 层 | 位置 | 认识菜单吗 |
| --- | --- | --- |
| 弹层定位、遮罩 / Esc 关闭、命令键回传 | `@ui-kit/components/context-menu` | 不认识。拿到一组 `{ key, label }`，回传 `key` |
| 权限、命令键语义、菜单身份 | 本目录 `useSidebarMenuAdmin.ts` | 认识 |
| 表单与保存后刷新 | 本目录 `SidebarMenuAdminLayer.vue` + 宿主回调 | 认识 |

这样拆的收益是真实的：`TagsView`、表格行、画布元素想加右键菜单时，直接用 `ContextMenu`
就够了，不会被拖进 `system:menu:*` 权限与 `menu.moveMenu` 接口。

## 装配链路

`frontend/layout-plugin.ts` 是唯一装配点，由宿主 `virtual:layout-plugins` 自动发现，不需要
`App.vue` 手工传组件：

```ts
class SidebarMenuAdminContributionImpl extends SidebarMenuAdminContribution {
  readonly id = 'system-user/sidebar-menu-admin'
  readonly component = SidebarMenuAdminLayer  // ContextMenu + 同一张 MenuForm
}
class SidebarMenuSortContributionImpl extends SidebarMenuSortContribution {
  readonly id = 'system-user/sidebar-menu-sort'
  readonly create = useSidebarMenuSort        // 由布局 Fiber 传入 onSaved
}

ctx.di.contribute(SidebarMenuAdminContribution, new SidebarMenuAdminContributionImpl())
ctx.di.contribute(SidebarMenuSortContribution, new SidebarMenuSortContributionImpl())
```

`AdminLayout.vue` 只用 `useAll(token)` 从容器取这两项；没有该插件时导航保持只读，也没有右键管理动作。
`@zjarlin/layout` 只提供这两个扩展点的**抽象类**（`interface` 会被擦除，不能当容器查询键），不承载实现。

## 宿主端口与边界

- **权限**：走 `@ui-kit/host` 的 `checkPermi`，编辑 `system:menu:update`、新建
  `system:menu:create`。两者都没有时右键不弹空菜单，拖拽也不可用。
- **菜单身份**：由宿主导航树塞进 `NavigationItem.data`（`SidebarMenuRef` =
  `MenuNodeData`：`menuId/menuType/menuParentId/runtimeResource`）。静态壳路由没有身份，
  右键与拖拽都不出现。
- **两类节点、两条写通道**：`system_menu` 的行有数字 `menuId`，编辑/新建/分组都走
  `/system/menu/**`；运行期资源（`runtime-resource:<code>`）在 `system_menu` 里**没有行**，
  身份是 `runtimeResource`，写通道是 `runtime_resource` 自己的 update ——
  它的「上级」是 `definition.menu.parentPath` 里的**目录绝对路径**（如 `/infra`），不是 `parent_id`。
  只判数字 id 的旧实现会让「基础设施」下那一串资源页连右键都弹不出来。
- **表单**：本模块只发 `menuId` / `parentId`，不 import 第二份编辑器；`MenuForm.vue` 仍是
  视图管理与侧栏右键共用的唯一实现。
- **刷新**：`SidebarMenuAdminLayer` 的 `onSaved` 由 `AdminLayout` 注入 `reloadNavigation`
  （重取菜单与权限身份）；排序同理，保存成功才刷新，失败保留原顺序。
- **排序请求**：`useSidebarMenuSort` 通过注入的 `resolveSystemServices().menu.moveMenu()`
  调 `PUT /system/menu/move`，只接受同级前后移动；保存期间禁止重入。
- **分组请求**：系统菜单用 `menu.changeParent({ nodeId, parentId })`（`parentId: 0` 是归根，
  与 `update` 的 `0` 方向相反，后端 `MenuTreeWriteService` 已标明）；运行期资源改用
  `RuntimeCrudService.definition/saveDefinition`，只改 `menu.parentPath`，其余定义位原样保留。
  「新建分组并移入」先建目录（`type: 1`、根节点、path 以 `/` 开头）再挂靠；
  挂靠失败会把刚建的目录删掉，不留看得见点不动的空入口。

## 接一个宿主需要什么

宿主的 `package.json` 把 `@zjarlin/system-user-ui` 列为直接依赖即可（Vite 会发现
`./layout-plugin`）。宿主自己的数据通道由布局层回调注入，本包不猜接口、不碰路由。
