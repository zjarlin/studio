# 系统区域包 Agent 指南

## 适用场景与职责边界

地区树（行政区划）的读取与维护，以及地区页与 IP 查询弹窗。对应 Kotlin
`studio/lib/system/area`（`AreaController`）。**不含**：地区数据维护页面（本仓没有增删改页面，
只有树读取与移动/改挂）、IP 归属地解析服务（`get-by-ip` 是编号查名，不查 IP 库）、
迁移与建表、HTTP 服务与响应信封。

## 真实入口与依赖

本包未发布，以仓库路径 `packages/system/system-area` 使用。

后端半边按 Kotlin `controller / service / model` 建子目录，**不要平铺在 `backend/` 根下**：

- [backend/controller/area-controller.ts](backend/controller/area-controller.ts)：`@Single(ApiController)
  class AreaController` —— 唯一的协议入口，五个端点，`routeKey = '/system/area'`。
- [backend/service/area-service.ts](backend/service/area-service.ts)：`@Single() class AreaService`
  （`@inject(DB_CONNECTION)`）、契约 `AreaApi`、连接表面 `AreaDbConnection`，以及
  `buildAreaTree` / `buildAreaBreadcrumb` / `validateParentChange` / `areaIdOf`。
- [backend/model/area-model.ts](backend/model/area-model.ts)：`AreaNode` / `AreaBreadcrumb` /
  `AreaChangeParentCommand` / `AreaMoveCommand`。**没有逻辑、没有 IO、不 import ORM。**
- [backend/index.ts](backend/index.ts)：后端唯一出口，Controller 与 Service 都从这里取。
- `@zjarlin/platform-http/backend` 的 `receiveJsonBody` / `queryFirst` / `queryText`：
  请求体与查询参数解析的唯一实现，Controller 不自己拼。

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
- **`tree` 的 `keyword` 是可选的单个查询参数。** 缺省等于不筛；把它写成必填会让
  `/system/area/tree` 无参请求回 400。
- 错误文案是契约（前端按文案分支），改动前先确认没有页面依赖。

## 验证与证据边界

```bash
cd /w/studio/packages/system/system-area
./node_modules/.bin/tsc --noEmit -p tsconfig.json
bun142 test tests
```

`tests/controller-di.test.ts` 单独守 **DI 装配**：`@Single(ApiController)` 能被 `getAll` 拿到、
`routeKey` 与 Kotlin 一致、路由表由实现反查、注入的连接就是宿主绑的那条。少了它，有人把
`@Single` 改回手工 `new` 时业务测试依然全绿（它们直接 `new AreaService(db)`）。

`tests/tree.test.ts` 逐条对照 Kotlin `AreaTreeTest`（唯一故意不同的两处是 `parent_id = 0` 的
根判定与由此消除的重复行，各有单测钉住）；`tests/service.test.ts` 用记录连接覆盖方言占位符、
`UPDATE` 参数形状、`NOT_HANDLED` 与全部错误文案。**记录连接不能证明 SQL 能执行**：真库证据在
`docs/features/ts-backend-migration/migration-ledger.md` 的「2026-11-23 于 182 取得」小节，
含 PG 五端点 + SQLite 79 条迁移后的同组调用。新增端点或改 SQL 时同步更新那张表，
没在 182 跑过就写「未验收」。
