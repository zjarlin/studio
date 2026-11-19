# 系统基础包 Agent 指南

## 适用场景与职责边界

参数配置、字典（类型 + 数据）、岗位三个基础域的**页面**，以及**后端半边的字典与系统参数读侧**
（Kotlin `studio/lib/system/foundation` 的 `DictDataController` / `DictTypeController` /
`SystemConfigController` 读端点）。岗位（`/system/post`）只有前端页面，后端未迁移。

**不含**：写侧 CRUD（`create` / `update` / `delete` / `delete-list` / `upsert` / `export-excel`）、
`/system/post` 后端、认证与会话、迁移与建表、HTTP 服务与响应信封（那三样在
`@zjarlin/system-api` 与宿主）。本包不实现「分页/排序/条件筛选」框架，只按 Kotlin 的既有
CRUD 语义逐条对齐。

## 真实入口与依赖

本包未发布，以仓库路径 `packages/system/system-foundation` 和 workspace 依赖使用。

前端半边：

- [pages.ts](pages.ts)：`import.meta.glob('./frontend/views/**/*.{vue,tsx}')`。
- [frontend/views/](frontend/views/)：四个列表页 + 三个弹窗表单。字典是「类型 → 数据」两级，
  数据页是唯一「有页面、无菜单」的入口（`hidden: true` + 带参 `path`，写在包根 `pages.config.json`）。

后端半边（`backend/`）：

- [backend/contract.ts](backend/contract.ts)：`FoundationDb{Connection,Session,QueryResult}` 结构类型、
  三张表的行类型、五个视图类型（`DictDataView` / `DictDataAuditedView` / `DictTypeView` /
  `DictTypeAuditedView` / `ConfigView`）、`FoundationPage<T>`、`FoundationApi`。
  **不 import ORM** —— 本包还有 `frontend/` 半边，前端类型检查不该去解析 TypeORM 的 `fs` / `net`。
- [backend/rows.ts](backend/rows.ts)：`dateTimeText` / `longText` / `intOf` / `boolOf` / `optionalText`
  与五个 view 映射。**两套形状各写一遍**（`simple-list` 精简形状与分页/`type` 的审计形状键顺序不同），
  键顺序照抄 JVM —— 比对脚本会按字节比。
- [backend/parameters.ts](backend/parameters.ts)：`identifierOf`、`dictionaryTypeOf`、`configKeyOf`、
  `pageNumberOf`、`pageSizeOf`、`optionalIntOf` / `optionalBooleanOf` / `optionalTextOf`。
- [backend/service.ts](backend/service.ts)：`FoundationService`（15 方法）、`entityConditions` /
  `configConditions`、`likeClause`、五条 `*_ORDER_BY_*` 常量。
- [backend/route.ts](backend/route.ts)：`dictDataRouteModule` / `dictTypeRouteModule` /
  `configRouteModule`、`SIMPLE_LIST_ALIASES` + `simpleListPaths(routeKey)`、`single()`、`firstValue()`。

## 契约事实（182 实测，逐字对齐，改之前先读）

| 端点 | 排序 | 形状与条件 |
| --- | --- | --- |
| `/system/dict-data/simple-list`（+5 别名） | **无 `ORDER BY`** | 精简形状，**无** `deleted` / `updater` / `creator` |
| `/system/dict-data/type?type=` | `sort ASC, id ASC` | 审计形状；`*Id` 总在且可 null，`updater` / `creator` 只在非 null 时出现 |
| `/system/dict-data/page` | `sort ASC, id ASC` | `total` 是**字符串**；`keyword` 搜 label/value/dictType 子串；`dictType` **精确等于** |
| `/system/dict-type/page` | **`id DESC`** | `keyword` 搜 name/type；`dictType` 参数**模糊**搜 `type` 列 |
| `/system/dict-type/jdbc2enum-options` | `type ASC` | 四个数组 + `defaultOutputMode:"source"`；`enumOutputPackage` 列**永不进响应** |
| `/infra/config/*` | `id DESC` | 无审计、无 `deleted`；`category`/`remark`/`type`/`value` 是 `EQ`，`key`/`name` 是 `LIKE` |

## 维护规则

- **`SIMPLE_LIST` 六个别名一个都不能少。** 少装一个的症状是「某个下拉框安静地变空」：
  请求 404 被 `request.ts` 吞成空数组，页面照常渲染。别名必须走 `simpleListPaths(routeKey)`
  拼成**绝对路径**再比 —— Kotlin 源码里 `"/list"` 是挂在 `route(spec.path)` 内部注册的相对写法，
  照抄成常量会和适配器给的绝对路径永不相等，六个全静默不命中。
- **`simple-list` 不要加 `ORDER BY`。** Kotlin `PersistentCrudOperations.simpleList` 不排序，
  顺序就是表的物理顺序。加 `ORDER BY sort, id` 会让「同一 `dictType` 下 `sort` 相同的两项」
  在前端下拉里换位 —— 那是可见变化，不是顺手优化。同理**不要**为了「对拍好看」去排序：
  两个库的物理顺序天然不同，对拍时按**行多重集**比，不按序列比。
- **重复键的两种语义不能混。** 委托参数（`pageNo` / `pageSize` / `keyword` / `status` /
  `dictType` / `type` / `id` / `key`）重复 → 400 `请求参数 <name> 格式错误`（`single()`）；
  CRUD 条件参数重复 → **取第一个**不报错（`firstValue()`）。这是 Kotlin 两条不同代码路径的行为。
- **条件参数先按逗号切、`trim`、丢空段、取第一个，再转类型。** 所以 `?type=1,2` 按 `1`、
  `?visible=true,false` 按 `true`。顺序反过来（先转类型）会在 `visible=1,2` 上报错，
  而 JVM 返回的是整表。
- **`likeClause` 用单层 `ESCAPE '\'`。** 双层在 sql.js 报 `ESCAPE expression must be a single
  character`（`/w/backend-ts/esc-probe.ts` 实测）。`%` / `_` **不转义**：`keyword=%` 回全量，
  `keyword=\` 只回 value 恰为 `%` 的那一行 —— 这是 Kotlin 的既有行为，不是缺陷。
- **`visible` 只认 `true` / `false`**（走 `optionalBooleanOf`），`visible=1` 是 400
  `请求参数 visible 格式错误`。`type` 与 `visible` 在 `ConfigCondition` 里**刻意保持 `string`**：
  一旦声明成 `boolean`，TypeScript 会替你把 `1` 收下，文案就变成别的了。
- **`total` 是字符串。** 主键与计数都是 BIGINT，真库里有 `2080523674778288146`；
  JSON number 在 2^53 以上丢精度。`id` 上限是 `Number.MAX_SAFE_INTEGER`，不是 int32。
  `identifierOf` 要接住 bigint、`+16` 形式，空串算格式错误（不是「未提供」）。
- **`pageSize=0` / `-1` 是「全量」，`pageNo<1` 回空页。** `pageNo=2147483647` 要回真 `total`
  但空 `list`（不能因为 offset 溢出就报错）。`pageSize=-2` / `-5` JVM 抛 `offset is too big`（500），
  TS 有意改成 400 `分页范围非法` —— **这是三处有意偏离之一**，别「修回去」。
- **未迁移端点回 `NOT_HANDLED`（→ 404），不要注册空实现。** 写侧只搬 `INSERT` 会让
  「新增成功但 `type` 是 NULL」——`type` 列是 `NOT NULL DEFAULT 2`，失败变成 500 而不是 400。
  **半搬比不搬更难排查。** 写侧依赖 `SystemConfigCrudMutationImpl`（`type` 未提交时补 2）与
  审计字段填充，两件事都在 CRUD 事务里，要搬就整块搬。
- **两份实现禁止。** 条件拼接、`LIKE`、分页兜底全在 `service.ts`；`route.ts` 只做 HTTP 解析。
  宿主 `backend-ts/src/index.ts` 只做装配（`new FoundationService(options.db)` + 三个
  `*RouteModule(foundation)`）。发现宿主里有第二份同形逻辑，先收敛再改 bug。
- `peerDependencies` 里的 `vue` / `element-plus` / `@zjarlin/ui-kit` 必须保持
  `peerDependenciesMeta.optional`：`bun142 install` 会在 workspace 里找不到 `ui-kit` 并报
  `error: Workspace dependency "@zjarlin/ui-kit" not found`。

## 验证与证据边界

本机只做编辑与只读静态核对，构建、测试与数据库在 182 执行。本包没有自己的 `node_modules`，
`tsc` 与 `bun` 都借宿主 workspace 的那一份（**用宿主那份 `./node_modules/.bin/tsc`，不要 `bun x tsc`**）：

```bash
cd /w/studio/packages/system/system-foundation && /w/backend-ts/node_modules/.bin/tsc --noEmit -p tsconfig.json
cd /w/backend-ts && bun142 test ../studio/packages/system/system-foundation/tests
cd /w/backend-ts && bun142 test tests          # 含 tests/contracts/dict.test.ts
```

- `tests/service.test.ts` 跑**真 sql.js 连接**（三表 DDL 照抄 `V20260926_110003__system_foundation_baseline.sql`），
  覆盖分页兜底、条件与排序、`LIKE` 转义、方言分支。**大数主键必须写成字符串**插入，
  否则 `insert` 那一步就丢精度，用例会「测过」但测的是错的值。
- `tests/route.test.ts` 是**记录式** API 路由契约：断言适配器收到的路径展开、重复键 400、
  逗号切分、`NOT_HANDLED`。
- 宿主 `backend-ts/tests/contracts/dict.test.ts` 是 19 条端到端契约（真 sql.js + 真适配器）。
- 真 PostgreSQL 端到端（831 / 144 / 17 行、`total` 字符串、`pageSize=0/-1` 全量、
  `pageNo<1` 空页、`pageNo=2147483647`、`keyword` 搜三列、`%`/`_` 不转义、`\` 只回一行、
  `get?id=` 大数与 `+16`、`get-value-by-key` 回数组）只在
  `docs/features/ts-backend-migration/migration-ledger.md` 的记录里有证据；探针是
  `/w/probe/e2e-foundation-pg.ts`。**sql.js 单测不能证明 PG 能执行。**
- 探针**只允许 GET，或已知 404 的 POST**。本轮有过一次生产库误写：
  清单里一条 `DELETE /system/dict-data/delete?id=16` 打到了**已实现该端点的 JVM**，
  把 `water_treatment` 的 `system_dict_data.id=16` 软删了（已恢复，并逐列为证）。

## 三处有意偏离（不是缺陷，别修回去）

1. `pageSize=-2` / `-5`：JVM `offset is too big`（500 文案），TS 是 400 `分页范围非法`。
2. `list-by-condition` 里 `creator` / `updater` 传非法值：JVM 抛英文 Jackson 栈
   （`Cannot construct instance of ...SystemUserDraft$Builder`），TS 是 400 `请求参数 creator 格式错误`。
3. 业务错误 HTTP 状态码：**TS 与 JVM 一致，一律 200 + `body.code`**；只有「路由没注册」才真 404。
   详见 `@zjarlin/system-api` 的 `legacy-app.ts` 与规格 R3.13 / R3.14。

## 未迁移的部分（不要假装测过）

- **写侧六个端点**（`create` / `update` / `delete` / `delete-list` / `upsert` / `export-excel`）
  与 `/system/post` 全部未迁移，打过来是 404 `请求地址不存在`。
- **`SystemConfigCrudMutationImpl`**：`/infra/config/create` 在 `type` 未提交时补 `2` 的钩子，
  挂在 CRUD 事务的 mutation SPI 上；TS 侧没有该 SPI，随写侧一起未迁移。
- **导出 Excel**：`export-excel` 依赖 Kotlin 侧的表头/字典翻译装配，未迁移。
