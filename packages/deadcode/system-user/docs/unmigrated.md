# 未迁移的部分（不要假装测过）

> 从包根 `AGENTS.md` 迁出。

- `MenuOverrides`（Kotlin `CrudMutationSpi`）：把后台表单提交转成人工覆盖的钩子，挂在 CRUD
  事务的 `afterUpdate` / `afterUpsert` 上。TS 侧没有 CRUD 生命周期 SPI，尚未迁移；
  `tests/service.test.ts` 头部注释同样写明。同步侧的「不吃掉已有覆盖」已实现并有用例。
- 菜单的写侧端点（`change-parent` / `move` / CRUD）与 `MenuOverrides`，打过来仍是 404。
- 部门通用 CRUD（`create` / `upsert` / `update` / `delete` / `delete-list`）未迁移。
- 角色 Excel 端点（`export-excel` / `get-import-template` / `import`）未迁移。
- **`tree` / `breadcrumb` 不吃条件参数**（`?name=x` 无效果，182 实测）：它们走的是
  `findAllBlocking()`，与 `queryFields` 无关。别因为「看起来该筛」而补上。
- **菜单显隐只有 `visible` 一个字段。** `system_menu.status` 已由迁移 `20261124.120000`
  删除；`visible = true` 是侧栏菜单，`false` 是详情页（可路由、可授权，不进侧栏）。
  `simple-list`（角色授权数据源）**不按 `visible` 过滤**，侧栏那侧的滤枝在前端
  `buildNavigation()` 与 `system-auth` 的 `hasVisibleAncestors()`。任何「再补一个启用位」
  的改动都会复活 2083
  地区管理那种「管理员改一个字段、侧栏读另一个字段」的断链。
