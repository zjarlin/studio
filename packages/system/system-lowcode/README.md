# system-lowcode

底座低代码工作台。原 `std-plugin-lowcode` 插件已并入仓库，作为核心包被 `std-studio` 直接依赖，不再走插件市场安装。

## 边界

- 后端 `backend/index.ts` 是 Cordis 插件 `lowcode`，壳在 `backend/server.ts` 里挂到根上下文：`std:lowcode` 服务 + 路由 `/api/lowcode/*`（壳自己的前缀，不经 `/api/plugins/*` 代理，租户/角色按会话主体鉴权，`viewer` 禁止写）。
- 前端 `frontend/index.ts` 是核心插件，壳在 `frontend/bootstrap.ts` 里按顺序加载；页面通过 `std:layout.register('page', …)` 进入路由/侧栏/菜单目录。
- 不再有 `host:view-catalog` 视图同步：菜单目录由壳 `menu-catalog` 插件从注册表整体合成并 `PUT /api/menu-catalog`，`/views`、`/views/sync` 两个插件时代的端点已删除。
- `host:action` 仍由宿主提供（动作执行器）；未提供时动作端点返回 503。

## 约定

- 表 `std_lowcode_resource`、`std_lowcode_contract`；`runtime_resource` 由壳的 `std:runtime-crud` 宿主能力读写。
- 内置只读资源 `system_dept` / `system_person` / `system_dept_person` 读取壳的 `studio_*` 表，不复制账号与部门实现。
- 页面 id `lc_<资源编码>`；`menu.visible === false` 且无 `page` 配置的资源不产出页面（登录/操作日志页由壳接管后即走这条）。
- 字段动作只允许声明式绑定（`online-code` / `host-action`），源码不进元数据。
- 低代码页面为独立挂载的子应用（`mountComponent`），避免依赖宿主全局注册。

## 校验

```sh
bun test tests
bun run typecheck
```

前端 `.vue` 由壳的 `vue-tsc` 一并检查（`std-studio` 的 `bun run typecheck`）。
