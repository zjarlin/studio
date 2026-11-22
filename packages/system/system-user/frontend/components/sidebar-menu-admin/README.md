# 侧栏菜单管理的宿主装配点

平台管理员可以在侧栏菜单项上右键「编辑菜单 / 新建同级菜单 / 新建子菜单」，也可以直接
把菜单拖到同级条目的上半区或下半区排序，不必先绕到「系统管理 → 视图管理」再找那一行。

本目录只放**装配**，不放状态机：

| 文件 | 职责 |
| --- | --- |
| `SidebarMenuAdminLayer.vue` | 把右键弹层与视图管理的 `MenuForm.vue` 接在一起，对外暴露 `open(item, event)` |
| `useSidebarMenuSort.ts` | 拖拽排序能力工厂：`canDrag` / `canDrop` / `move`，接到 `NavigationMenu` |

右键状态机、展示件与类型（`SidebarContextMenu` / `useSidebarMenuAdmin` /
`SidebarContextMenuItem` / `SidebarMenuRef` / `SidebarMenuTarget`）属于布局层，
实现在 `@zjarlin/layout/sidebar-menu-admin`（`studio/packages/common/layout/frontend/sidebar-menu-admin`）。
本包不复制一份，也不为它们另建转导出入口。

## 装配链路

`frontend/layout-plugin.ts` 是唯一装配点，由宿主 `virtual:layout-plugins` 自动发现，不需要
`App.vue` 手工传组件：

```ts
ctx.layout.register(LAYOUT_SIDEBAR_MENU_ADMIN_SLOT, {
  id: 'system-user/sidebar-menu-admin',
  component: SidebarMenuAdminLayer,      // 右键弹层 + 同一张 MenuForm
})
ctx.layout.register(LAYOUT_SIDEBAR_MENU_SORT_SLOT, {
  id: 'system-user/sidebar-menu-sort',
  create: useSidebarMenuSort,            // 由布局 Fiber 传入 onSaved
})
```

`AdminLayout.vue` 只从布局注册表取这两项；没有该插件时导航保持只读，也没有右键管理动作。

## 宿主端口与边界

- **权限**：走 `@ui-kit/host` 的 `checkPermi`，编辑 `system:menu:update`、新建
  `system:menu:create`。两者都没有时右键不弹空菜单，拖拽也不可用。
- **菜单身份**：由宿主导航树塞进 `NavigationItem.data`（`SidebarMenuRef`：
  `menuId/menuType/menuParentId`）。静态壳路由没有身份，右键与拖拽都不出现。
- **表单**：本模块只发 `menuId` / `parentId`，不 import 第二份编辑器；`MenuForm.vue` 仍是
  视图管理与侧栏右键共用的唯一实现。
- **刷新**：`SidebarMenuAdminLayer` 的 `onSaved` 由 `AdminLayout` 注入 `reloadNavigation`
  （重取菜单与权限身份）；排序同理，保存成功才刷新，失败保留原顺序。
- **排序请求**：`useSidebarMenuSort` 通过注入的 `resolveSystemServices(inject).menu.moveMenu()`
  调 `PUT /system/menu/move`，只接受同级前后移动；保存期间禁止重入。

## 接一个宿主需要什么

宿主的 `package.json` 把 `@zjarlin/system-user-ui` 列为直接依赖即可（Vite 会发现
`./layout-plugin`）。宿主自己的数据通道由布局层回调注入，本包不猜接口、不碰路由。
