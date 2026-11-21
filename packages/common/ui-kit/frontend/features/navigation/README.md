# 菜单导航

侧栏展开时，有菜单编辑权限的用户可直接拖动菜单到同级条目的上半区或下半区；
蓝色插入线表示落点。将首页拖到首条菜单上方即可置顶，松手保存到后端，刷新后保持顺序。
实现复用 `NavigationMenu`，排序能力由 `system-user` 的布局插件注册到 `@zjarlin/layout` 扩展点；没有该插件时导航保持只读。
浏览器验收 `npm run test:menu-admin:browser` 覆盖真实拖放、刷新持久化、无效放置和保存失败。

业务入口来自依赖包 `/pages` 与页面 `v-meta:id` 锚点。后端生效菜单决定名称、图标、路径、层级、显隐及缓存；`router.ts` 按已安装组件动态装配，不从组件文件名猜路径。

运行期 CRUD 资源是一个受控例外：宿主在同一轮导航装配中读取 `/runtime-crud/resources`，把资源定义里的 `menu`
遍历成菜单记录，并将 `runtimeResource` 写入路由元信息；页面组件仍复用 `@zjarlin/runtime-crud-ui` 的 `RuntimeData`。

旧 `系统管理` 目录下可被普通 CRUD 替代的页面继续保留，用于与运行期资源逐项对照；导航装配只在内存副本的页面名称后追加
`（已弃用）`，不修改 `system_menu`、权限或旧路由。`视图管理` 仍保留原有树形菜单管理实现，不追加该标记；运行期资源在追加到菜单树后也不带该标记。

`catalog.mjs` 只负责生效菜单的侧栏、授权路径与缓存计算。演示菜单由 `defaults.mjs` 从同一构建契约派生，不维护静态菜单或旧目录升级器。人工覆盖在后端 CRUD 事务里持久化，恢复源码默认值才会清除覆盖。

技术路由名属于代码锚点，内部链接按名称跳转；首页锚点 `ApplicationHome` 决定 Logo、面包屑和固定页签的目标。页面缓存键包含路由身份，直接刷新动态地址时不会复用装配前的 404 缓存。

2026-11-06：提交 `66cdc0f` 的 TeamCity 8327/8328 后端及前端构建、测试、开发部署通过；隔离 API 的真实构建产物浏览器验证覆盖 7 页、5 个自定义地址、内部链接、直接刷新和菜单重置。该证据不代表真实业务数据或桌面验收。
2026-11-06（菜单空白的三个独立成因）：`createI18n({ flatJson: true })` 会原地改写传入的 `messages`，装配时改传 `copyMessages()`；权限接口 `AuthMenu` 现在返回 `type/status/sort`，缺失时前端按「有 component 即页面」判定；迁移 `V20261106_190000` 把 4008 改写到 `iot/assets/index` 并停用重复行，`examples` 目录不再被采集器按名字整目录跳过。

## 侧栏右键菜单管理（共享件）

管理员直接把鼠标放在侧栏菜单上右键，就能「编辑菜单 / 新建同级菜单 / 新建子菜单」，
不必先绕到「系统管理 → 视图管理」找那一行；编辑走的是视图管理同一张表单，名称、图标、
路由、排序、上级一次改完，不存在第二份菜单编辑器。

- 实现下沉在 `studio/packages/system/system-user/frontend/components/sidebar-menu-admin`，
  water-treatment 与 iot-platform 共用同一份状态、权限与命令键；
- `catalog.mjs` 的 `menuData(row)` 给每个导航节点带上 `data.menuId/menuType/menuParentId`，
  只透传、不解释；静态壳路由没有身份，因此右键不出现管理动作；
- 系统宿主通过 `@zjarlin/system-user-ui` 的 `./layout-plugin` 自动注册 `SidebarMenuAdminLayer.vue` 与排序工厂；
  `AdminLayout` 只读取布局注册表，没有系统包时导航保持只读；
- 验收：`ui/scripts/menu-admin.e2e.mjs`（接口夹具，覆盖三个入口、改名后侧栏即时刷新、
  上级候选不含自己、新建子菜单回填上级）。
