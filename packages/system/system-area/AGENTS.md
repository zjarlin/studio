# 系统区域包 Agent 指南

## 适用场景与职责边界

地区树（行政区划）的读取与维护，以及地区页与 IP 查询弹窗。对应 Kotlin
`studio/lib/system/area`（`AreaController`）。**不含**：地区数据维护页面（本仓没有增删改页面，
只有树读取与移动/改挂）、IP 归属地解析服务（`get-by-ip` 是编号查名，不查 IP 库）、
迁移与建表、HTTP 服务与响应信封。

## 真实入口与依赖

本包未发布，以仓库路径 `packages/system/system-area` 使用。

- [backend/contract.ts](backend/contract.ts)：`AreaApi` 与 `AreaDbConnection`（结构类型，不 import ORM）。
- [backend/service.ts](backend/service.ts)：`AreaService`、`buildAreaTree`、`buildAreaBreadcrumb`、
  `validateParentChange`、`areaIdOf`。
- `backend-ts/src/legacy/system-area-routes.ts`：`areaRouteModule` —— 宿主旧 `/admin-api/**` 适配器模块；不再属于本功能包。
- [backend/trpc.ts](backend/trpc.ts)：`createAreaRouter` —— 新页面的主入口。
- `@ui-kit/system-services/backend` 的 `jsonObjectBody`：请求体解析与两条固定文案的唯一实现。
- `@zjarlin/platform-db/shared` 的 `toDialectPlaceholders`：`?` → `$n` 的唯一转换点。

`peerDependencies` 里的 `vue` / `element-plus` 是**前端页面**用的，且标了
`peerDependenciesMeta.optional`：后端宿主装本包时不会把 vue 拖进依赖图（实测 bun 1.4.2）。
不要为了「好看」把它们挪到 `dependencies`。

## 维护规则

- **SQL 只选真实存在的列。** `system_area` 只有 `id / name / type / parent_id`。Kotlin 的
  `allScalarFields()` 会去选 `create_time` 等审计列，那是 JVM 侧 `/system/area/tree` 返回 500 的
  直接原因；不要「对齐 Kotlin」把它加回来，除非同时补迁移。
- **编号一律十进制字符串对外。** `id` / `parentId` 出协议是 `string`，进请求两种形状都收，
  但只接受字符串与安全整数；对象/浮点必须报 `请求参数 <name> 格式错误`。
- **`ip` 是地区编号，不是 IP。** 别在这里加 IP 库依赖；那是另一个能力。
- **`parent_id = 0` 不要无条件当「无父级」。** 表里 `id = 0` 是真实节点（全球）时，`0` 是普通
  父级；判成根会让每个国家在顶层重复一遍。判据写在 `buildAreaTree` 的 `zeroIsParentless`，
  两个分支各有一条单测，改之前先读那两条。
- **tRPC 的 `tree` 入参整体可选。** `TreeInput` 是 `.optional()` 包着的对象；去掉 `.optional()`
  会让不带 input 的调用回 400（实测过）。
- 错误文案是契约（前端按文案分支），改动前先确认没有页面依赖。

## 验证与证据边界

```bash
cd /w/studio/packages/system/system-area
./node_modules/.bin/tsc --noEmit -p tsconfig.json
bun142 test tests
```

`tests/tree.test.ts` 逐条对照 Kotlin `AreaTreeTest`（唯一故意不同的两处是 `parent_id = 0` 的
根判定与由此消除的重复行，各有单测钉住）；`tests/service.test.ts` 用记录连接覆盖方言占位符、
`UPDATE` 参数形状、`NOT_HANDLED` 与全部错误文案。**记录连接不能证明 SQL 能执行**：真库证据在
`docs/features/ts-backend-migration/migration-ledger.md` 的「2026-11-23 于 182 取得」小节，
含 PG 五端点 + 五 tRPC 过程 + SQLite 79 条迁移后的同组调用。新增端点或改 SQL 时同步更新那张表，
没在 182 跑过就写「未验收」。
