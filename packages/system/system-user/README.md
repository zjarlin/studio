# 用户与权限页面包

`@zjarlin/system-user-ui` 提供系统管理域的用户、部门、角色、菜单页面，以及个人中心组件，并附带一个可跨宿主复用的侧栏菜单快捷管理件。页面不自己发请求之外的任何宿主假设：接口来自 `@zjarlin/system-api`，通用组件来自 `@zjarlin/ui-kit`，两者都是 `peerDependencies`。

## 页面注册

[pages.ts](pages.ts) 只做一件事：

```ts
export const pages = import.meta.glob('./frontend/views/system/**/index.vue')
```

glob 只覆盖 `frontend/views/system/<模块>/index.vue`，因此 **`frontend/views/Profile/` 下的组件不会进入页面表**（注释里写明：个人中心由宿主通过 props 装配，不注册旧宿主专用 Profile 页面）。应用壳拿到 `pages` 后自行拼路由，并叠加后端菜单。

## 页面清单

| 页面 | 组件 | 路由 | `v-meta` 组件名 |
| --- | --- | --- | --- |
| 部门管理 | [dept/index.vue](frontend/views/system/dept/index.vue) | `/system/dept` | `SystemDept` |
| 角色管理 | [role/index.vue](frontend/views/system/role/index.vue) | `/system/role` | `SystemRole` |
| 视图管理 | [menu/index.vue](frontend/views/system/menu/index.vue) | `/system/menu` | `SystemMenu` |
| 用户管理 | [user/index.vue](frontend/views/system/user/index.vue) | `/system/user` | `SystemUser` |

- 菜单页的 `index.vue` 只声明 `v-meta` 并装配 [MenuManagement.vue](frontend/views/system/menu/MenuManagement.vue)，交互主体在同目录那个文件里；细节见 [menu/README.md](frontend/views/system/menu/README.md)。
- 用户页左栏是部门树（[DeptTree.vue](frontend/views/system/user/DeptTree.vue)），点击节点把 `deptId` 塞进查询条件。
- 部门页同时用到用户接口，用来展示/选择部门负责人（[DeptForm.vue](frontend/views/system/dept/DeptForm.vue)）。
- 每个表单都是独立 SFC：`DeptForm` / `RoleForm` / `RoleAssignMenuForm` / `RoleDataPermissionForm` / `MenuForm` / `ResetMenuDefaults` / `UserForm` / `UserImportForm` / `UserAssignRoleForm`。

## 个人中心

`frontend/views/Profile/` 是**给宿主装配的两份实现**，都要求宿主注入能力，不绑定认证 Store：

- [Index.vue](frontend/views/Profile/Index.vue)：`ProfileUser`（摘要卡）+ `BasicInfo`（基本资料）+ `ResetPwd`（改密码）的整页布局，直接用 `@zjarlin/system-api/system/user/profile`。文件头有 `TODO 收敛个人资料页布局与表单状态`，其中 `UserSocial` 标签页已注释掉。
- [PersonalCenter.vue](frontend/views/Profile/PersonalCenter.vue)：无 store 依赖的纯受控编辑器，props 为 `profile`、`demo`、`t`、`readAvatar(file)`、`saveProfile(changes)`、`changePassword(old, new)`；演示模式不渲染密码框。装配示例与约束见 [Profile/README.md](frontend/views/Profile/README.md)。

## 后端接口

按子路径从 `@zjarlin/system-api` 引入，无自带 HTTP 客户端：

| 子路径 | 使用方 |
| --- | --- |
| `system/user` | 用户列表与增删改、状态开关、导出、重置密码；部门页的负责人下拉 |
| `system/dept` | 部门树、部门页 CRUD、角色数据权限的部门选择 |
| `system/role` | 角色页 CRUD、导出、分配菜单、数据权限 |
| `system/menu` | 菜单树 CRUD、状态开关、`moveMenu` 同级排序 |
| `system/permission` | 角色分配菜单、用户分配角色 |
| `system/post` | 用户表单里的岗位选择 |
| `system/user/profile` | 个人资料读取与更新、改密码 |
| `system/user/socialUser` | 社交账号绑定（当前入口已注释） |

## 侧栏菜单快捷管理（额外导出）

`@zjarlin/system-user-ui/components/sidebar-menu-admin` 不是页面，是一个**可装配到任意宿主导航上的管理件**：在侧栏菜单项上右键即可编辑/新建同级/新建子级，或直接拖拽同级排序，不用先跳去「视图管理」找那一行。

导出内容（[frontend/components/sidebar-menu-admin/index.ts](frontend/components/sidebar-menu-admin/index.ts)）：

- `SidebarContextMenu`：纯展示件，只管定位、Esc 关闭、把命令键回传，不碰接口/权限/路由。
- `useSidebarMenuAdmin({ onEditMenu, onCreateMenu, onSaved })`：右键状态机 + 权限判定（`@ui-kit/host` 的 `checkPermi`，编辑 `system:menu:update`、新建 `system:menu:create`，两者皆无则不弹菜单）。
- `useSidebarMenuSort(onSaved)`：拖拽排序，只接受同级前后移动，走 `PUT /system/menu/move`（`moveMenu`）。
- 类型 `SidebarContextMenuItem` / `SidebarMenuRef` / `SidebarMenuTarget`。

设计边界（详见 [该目录 README](frontend/components/sidebar-menu-admin/README.md)）：菜单身份由宿主塞进 `NavigationItem.data`（`menuId/menuType/menuParentId`），静态路由没有身份就没有右键菜单；表单一律复用视图管理的 `MenuForm.vue`；保存后怎么刷新由宿主 `onSaved` 决定（重取权限快照重建动态路由 / 重拉导航树）。

## 依赖

`vue@^3.5`、`element-plus@^2.9`、`@zjarlin/system-api`、`@zjarlin/ui-kit`，全部由宿主提供。

## 验证

纯逻辑单测（根节点 `parentId` 归一与路径校验）不依赖 Vue / Element Plus：

```bash
node --test 'packages/system/system-user/frontend/**/*.test.mjs'
```

宿主 `ui/` 的 `npm test` 与 `studio` 的 `test:system-user` 都会跑同一组用例；页面与表单纯逻辑优先抽成
`.mjs` + `.d.mts`（同 `ui-kit/features/account/session.mjs` 的写法），不要把可测逻辑埋在 SFC 里。
