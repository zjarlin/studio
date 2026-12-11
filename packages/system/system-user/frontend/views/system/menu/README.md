# 页面入口

## 视图声明边界

`index.vue` 只声明 `v-meta` 视图和装配 `MenuManagement.vue`，视图默认值由宿主依赖驱动的扫描器采集。
本次拆出声明职责，既有 `MenuManagement.vue` 保留原交互；视图管理旧容器的体积例外仅针对这次无行为变化的搬移，后续修改内部职责时按组件规范拆分。

## 视图 ≠ 侧栏菜单

同一张表里的行都叫**视图**，按用途分三类：`目录`（虚拟分组）、`页面`（真页面，含详情页）、`按钮`（权限点）。
侧栏只渲染其中「`visible` **且**祖先链全 `visible`」的那部分，所以：

- **`visible` 是唯一判据**：`true` = 侧栏菜单，`false` = 详情页（**路由注册、角色分配树里照常出现**，只是不进侧栏）。
  历史上还有一个 `status` 列与它逐行同值，管理员改 `status`、侧栏读 `visible`，于是「打开了却不出现」
  （2083 地区管理的原症状）；那一列已由迁移 `20261124.120000` 删除。
- 详情页用 `hidden: true` 声明（落库 `visible = false`）；
- 角色授权的数据源是 `GET /system/menu/simple-list`，它**不按 `visible` 过滤** —— 详情页也要能被授权。
  侧栏那侧的滤枝在前端 `buildNavigation()` 与 `system-auth` 的 `hasVisibleAncestors()`（都要逐级往上查祖先），
  授权侧不参与；
- 列表里的「导航栏显示」列就是这条区分，隐藏视图标 `隐藏`，按钮不参与（按钮跟着父视图显示）。
  两处文案用同一个名字：后台侧栏与移动导航条读的是同一份菜单项（`useAppShell` 算一次的 `MENU_ITEMS`），
  在这里改一次两端同时生效。

## 根节点的 parentId 有两套标记

种子与恢复库里根视图的 `parent_id` 是 `NULL`，树选择器用 `0` 表示「主类目」，读接口又把 `0` 归一成
`parentId: null`（目录同步按 `menu.parent?.id ?: 0L` 处理，两者等价）。`MenuForm` 因此一律走
[menu-parent.mjs](menu-parent.mjs) 的 `resolveParentId()` 回填与提交：原样回填 `null` 会让树选择器显示空白，
提交时也无法把子视图移回「主类目」；旧版路径校验还会把根节点当子视图，根视图（`path` 以 `/` 开头）
改名都会报「路径不能以 / 开头」。

`menuPathError()` 是同一份纯函数里的校验，规则只剩两条：根节点要求 `path` 以 `/` 开头，
外部链接（`http(s):` / `mailto:` / `tel:`）与按钮（`type=3`）跳过。

**子视图允许绝对路径**（`/` 开头）：路由装配与侧栏都把「以 `/` 开头」当成站点根地址
（`menu-routes.mjs` / `catalog.mjs`），所以「挂在某个目录下、地址仍在站点根」是合法形态。
旧规则把子视图的 `/` 一律判错，于是同步按声明把页面挂到目录、同时用覆盖保留旧地址时
（2026-12-08「我的」：`parent=移动端`、`path=/m/me`），这一行在表单里连改名都保存不了。
用例在 [menu-parent.test.mjs](../../../../tests/menu-parent.test.mjs)，不依赖 Vue / Element Plus。
