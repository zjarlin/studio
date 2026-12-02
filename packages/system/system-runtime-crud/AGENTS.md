# 运行时 CRUD Agent 指南

## 适用场景与职责边界

对已有 PostgreSQL 或 sql.js 表提供运行时 CRUD。只允许受信后台登记资源；浏览器只提交资源编码与字段值，不能指定表或 SQL。本包不创建表、不维护迁移、不签发令牌、不创建 HTTP 服务，也不负责连接池与响应信封。

## 真实入口与依赖

本包尚未发布，以仓库路径 `packages/system/system-runtime-crud` 和 workspace 依赖使用。[backend/index.ts](backend/index.ts) 是 `.` 与 `./backend` 的公共入口，[README.md](README.md) 提供 API 表与最小接入示例。

- [backend/database-runtime.ts](backend/database-runtime.ts)：`RuntimeCrud` 实现、`RuntimeCrudApi` 契约，以及 `RuntimeCrudDbConnection` 连接能力契约（对 ts-grm `Db` 的 `Pick`，只留 `dialect` / `connection` / `transaction` / `pages` / `pagesIn` / `queries` / `queriesIn` / `inserts` / `insertsIn` / `updates` / `updatesIn` / `deletes` / `deletesIn` / `useDescriptors`；`connection` 只为表结构内省而开，**不要**在业务路径上用它跑裸 SQL）。
- [backend/route.ts](backend/route.ts)：`runtimeCrudRouteApp`，`/admin-api/runtime-crud/**` 八端点（六个 CRUD + 两个登记入口）；用 `defineRouteApp`（内部 `new Elysia()`），声明表由 `app.routes` 反查。
- [backend/registration.ts](backend/registration.ts)：**零代码登记**的判据 —— 表结构 → `definition` 草案（`registrationDraftOf`）、草案/登记 → 一组问题（`registrationProblemsOf`）。不落库、不判权限。
- [backend/decimal.ts](backend/decimal.ts)、[backend/long.ts](backend/long.ts)：精确数值规范化；不可先转为 JavaScript number。
- `@zjarlin/grm-db/backend`：库访问的**唯一入口** —— 描述符端口（`pages` / `inserts` / `updates` / `deletes` / `useDescriptors`）、字段投影、写失败分类，以及**表结构内省**（`tableNamesOf` / `tableSchemaOf` / `tableColumnsOf` / `storageTypeOf`）都在那里。内省**不要在本包再写一份**：方言的分支与类型词表归一化各只此一处，两处各写一份的症状是「同一张表在契约读侧与运行期 CRUD 上类型不同」。
- `@zjarlin/grm-db/shared`：只用它的字段词表（`dbFieldTypeOf` / `avueRenderTypeOf`）与标识符校验（纯函数、零 import，浏览器侧也安全）；写失败分类**用** `grm-db` 根入口的 `classifyDbWriteFailureOf()` —— `shared` 那份 `classifyDbWriteFailure()` 不认 `cause`，会把事务内的唯一冲突判成 500。
- `@zjarlin/platform-http/shared`：复用调用上下文与平台错误；认证上下文由宿主可信解析。

宿主传入已打开、方言为 `postgres` 或 `sqlite` 的 ts-grm `Db`（收窄成 `RuntimeCrudDbConnection`），
并提供 `runtime_resource(code, definition)` 登记表及目标业务表。`definition` 为 JSON 文本，包含 `code`、
`table`、`id`、可选 `tenantColumn`、`permissions` 和 Avue 原生 `option`。登记表的模型名是
`RuntimeResource`（宿主 `registerGrmModels()` 注册的那一个），**不要**另起第二个模型。

运行期表**只登记描述符、不建模型**：`@ts-grm/core` 的 `ALL_MODEL_MAP` 是模块级 Map，重名抛
`Duplicate models with same name`，而编辑器每改一列就要换一次列集合；且 `model()` 只收一个静态
`idKey`，复合主键表进不去。登记走 `db.useDescriptors('system-runtime-crud', [...])`，注意它是
**按 owner 整组替换** —— 每次变动必须提交全量（见 `republishDescriptors()`）。

另外需要 `structuredClone` 与 `crypto.randomUUID`。`RETURNING` 两种方言都支持
（迁移前那条「sql.js 不能用」是 **TypeORM 按驱动类型拦掉**的），所以写后读回是一条语句。

## 维护规则

`RuntimeCrud` 提供 `registrableTables`、`registrationDraft`、`resources`、`metadata`、`page`、`create`、`update`、`delete`；数据库连接可结构化满足最小接口，无需复制驱动或引入私有驱动入口。

路由在本包，**不要**再往 `@zjarlin/system-api` 加 router 或接口镜像：
那个包是协议适配层（信封、错误翻译、404/405 判定），它不该知道运行时 CRUD 有哪些操作。
动态段 `code` 必须从 URL 原文取（Elysia 的 `params` 对非法百分号给 `undefined`，
会让 `400 资源编码非法` 退化成「资源不存在」）。

- 表、列、字段名必须通过标识符白名单，值必须参数化。**不要在业务代码里退回 `db.query()` 手写 SQL**：
  这一层存在的意义就是把引号/占位符/CAST 交给 `grm-db` 的端口；描述符名就是资源编码（没有 `RuntimeTable:` 前缀）。
- **不要出现裸 `db.query()`**：这一层是零手写 SQL 的，连登记表自身也走 `db.queries('RuntimeResource', …)`。
- 方言差异**一处都不要在本包判**：`bigint` 的 CAST、`ILIKE`/`LIKE` 的选词、`contains` 的
  `cast(列 as text)`、排序的列限定全在 `grm-db` 里按描述符决定。新增方言相关行为前先补
  `tests/dialect-parity.test.ts` 的断言 —— 那条对拍是唯一能证明「两个方言语义一致」的东西。
- 租户资源只取 `visitTenantId` 并在缺失时 403；不得回退主体 `tenantId`。跨租户访问授权由宿主负责。租户列不能登记为用户字段，查询与写操作均按访问租户限定。
- `storage.create/update=false` 的已登记字段随整表单提交时忽略；未登记字段拒绝。metadata 递归剥离所有层级的 `storage`，并转换成 `addDisabled/editDisabled`。
- 资源列表跳过损坏的登记定义，避免单条配置遮蔽其它资源；单资源调用仍会返回定义校验错误。分页 `total` 是精确十进制字符串，不能为了 JavaScript 方便转成 `number`。

新增或更新成功后，仅同时具备读取权限时返回完整行；否则只返回资源主键，不能让写权限隐式扩大为读权限。
- decimal 与 long 优先接收字符串；已经失真的 number 无法恢复精度。sql.js 的 decimal 数值存储精度需单独验收。
- `storage.generate: true` **只对 64 位整数主键**成立：宿主发号器给 19 位雪花号，而
  `storageTypeOf()` 把 `smallint` / `integer` / `bigint` 都归成 `long`。判据在
  `registration.ts` 的 `generatedByHost()`（读 `TableColumn.integerWidth`），
  改它之前先看那条注释里的实测：`system_area.id` 是 `integer`，按宿主发号走
  每次新建都 `500`（`22003 out of range`）。`grm-db` 侧新增位宽请走
  `integerWidthOf()`，**不要**给 `DbFieldType` 加 `int32` 这类词 —— 写入侧
  只有「64 位整数」一条校验路径。
- 写失败的**三档**别合并：`conflict`（23505/23502/23514，回 409「数据约束冲突」）、
  `reference`（23503，也回 409）、以及**库拒绝这次输入**（`isDbRejectionOf()`：PG 的
  `22` 类文本超长/时间格式/数值越界、`42` 类缺表缺列；sql.js 按 `no such table` /
  `no such column` 文案）→ 400「数据库拒绝该操作」（JVM 同形）。剩下的才是 500。
  三档分别对应「改个值能过但提示不同」的三种情形，合并任何两档都会让提示说错话 ——
  实测见 `grm-db` 的 `isDbRejectionOf()` 里那张 JVM/TS 对照表。
- 读回值必须与写入值同口径规范化：`long` 走 `longText()`（`canonicalLong()` + 按类型分层的校验错误），
  `decimal` 走 `decimalText()`。驱动原文（PG 字符串、sql.js `CAST(... AS TEXT)`）可能带前导零或已舍入，
  直接透传会让同一字段的读写表示法不一致。

## 登记入口（零代码）

两条端点让「登记一张表」也不写代码：

| 端点 | 回答 |
| --- | --- |
| `GET /runtime-crud/tables` | 库里有哪些表、哪张能登记、哪张已登记（`registrable: false` 的表也列出并给出 `reason`） |
| `GET /runtime-crud/registration/draft?table=<t>` | 这张表的 `definition` 草案 + 这份登记有什么问题 |

**判据只有一份**：`registrationProblemsOf()`。`/registration/draft` 与 `RuntimeCrud.create()` 里
的 `validateResourceRegistration()` 都调它 —— 「草案说没问题、一存就 500」是最坏的形状，
而它只需要一处偷懒就会出现。改这条判据时两处都会跟着变，不要为其中一处另写一份。

### 撤销也是对等的：`DELETE /runtime-crud/runtime_resource/delete?id=<code>`

删登记行**只摘掉那份 `definition`**：目标业务表与数据原封不动（`delete()` 只对
`runtime_resource` 一张表发 DELETE）。要撤销一张表的页面，正确做法正是删登记。

这一条曾经**完全不可用**：`V20261120_120000` 给登记表自身的 `permissions.delete` 留了空串，
而 `allowed()` 的第一句是 `permission.length === 0 → false` —— 空权限点表示「这个操作不提供」，
**连 `*:*` 与 `super_admin` 都不放行**。后果是零代码登记只能建、不能拆（实测 107 条探针
资源一条都撤不掉，唯一出路是 `psql` 直连删行），而 `code` 是全局键（也是菜单路径与权限点
前缀），一条废弃登记会一直占着那个编码。修法是
`V20261209_100000__runtime_resource_delete_permission.sql`（两侧各一条）。

**不要为了让登记撤得掉而放宽 `allowed()` 的判据**（比如让 `*:*` 越过空权限）：
那会让「不提供这个操作」与「你没这条权限」变成同一件事，而它们的处置完全不同 ——
前者是产品决定，后者是角色配置。修的是**登记里的值**，不是判据。

三条不要动的默认：

1. **`tenant_id` 自动识别成租户列。** 本仓 71 张表带这个列名。草案若把它当普通字段，
   后果不是「少配一个开关」：表单上出现租户输入框（可以把数据搬到别的租户）、响应体里带着
   `tenantId`（把每家租户的编号显示给所有人）、`definition.tenantColumn` 为空（`page`
   **返回全部租户的行**）。第三条是安全问题，不是配置问题。
2. **`permissions` 落成四条 `<code>:<动作>` 占位**（`placeholderPermissionsOf()`），
   不是空串。`parseResource()` 对 `undefined` 报 `资源权限必须是对象`（400），所以这个键
   必须在；而**空串不行**：`allowed()` 的第一句是 `permission.length === 0 → false`，
   **在** `*:*` 与 `super_admin` 之前就返回 —— 空串的语义是「这个操作不存在」，连超管都
   不放行。改前的草案给四个空串，于是「照草案登记」等于登记一张谁也访问不了的表
   （实测：登记 200、`/resources` 里没有、`metadata` 403）。

   「填占位会让一张表默认对所有人开放」这条**改前的理由有实测反例**：权限点不是出现在
   登记里就被授予，它要经 `system_menu.permission` → `role_menu_mapping` → 用户。
   真库 `wt_fresh_probe` 上 14 条登记的权限点（`simulator:read` 那类）在 `system_menu`
   里**一条都没有**，它们能跑通只因为超管带 `*:*`。真正决定谁能访问的仍是角色配置。

   `permissions-empty` 那条 warning 保留，但它现在只对**手写**登记生效（迁移里那几条
   只读登记正是这个形状），文案要说清「空串 = 连超管都不放行」。
3. **「表不存在」的登记放过。** 「先登记、后建表」是真实次序（低代码向导先描述表、再跑迁移），
   而它没有数据风险：那条资源被访问时仍以「表不存在」失败，草案端点会报 `table-missing`。

`storage.create` / `storage.generate` 的**唯一**正确来源是内省的三位 `primary` / `generated` /
`generatedAlways`：

- `generated: true` ⇒ `create: false`（PG 的 `GENERATED ALWAYS` 显式提交值报 `428C9`，
  那是 SQLSTATE `42` 类 → `classifyDbWriteFailureOf()` 判 `rejected` → **500**）；
- `generatedAlways: true` ⇒ 登记成 `generate: true` 是**必然失败**，必须是 `error` 而不是 warning；
- `BY DEFAULT` / 序列 / SQLite 的 rowid 别名 ⇒ 显式提交会被接受，只是不合口味，`warning`。

## 生命周期与错误

宿主拥有连接与关闭生命周期，调用时必须传入当前上下文。读写事务由连接实现提交或回滚；文件持久化策略也由连接和宿主负责。本包不注册后台任务或全局状态。

未登录、无权限、资源或行不存在、参数非法、约束冲突分别使用 `authentication`、`authorization`、`notFound`、`validation`、`conflict` 平台错误，HTTP 层映射为 401/403/404/400/409。未知数据库异常必须作为内部错误继续上抛，由 HTTP 层映射为 500；不得包装成 `validation`。维护时保留既定错误文案，不把数据库实现细节写进响应。

## 验证与证据边界

[tests/canonical.test.ts](tests/canonical.test.ts) 覆盖数值边界；[tests/database-runtime.test.ts](tests/database-runtime.test.ts) 在**真 sql.js 库**上断「库里留下了什么 + 返回了什么 + 抛了哪类错误」（权限、租户、递归 metadata 清洗与列类型词表归一、写接口最小返回、分页与查询操作符、精确计数、损坏登记隔离、字段白名单、只读字段忽略、错误映射、方言校验、动态实体增摘）；[tests/dialect-parity.test.ts](tests/dialect-parity.test.ts) 是双方言对拍，只在给了 `TS_PG_URL` 时跑 PostgreSQL 一侧。

假连接、以及「只跑 sql.js」，都不能证明另一个方言的语义一致。要断言跨方言一致就放进对拍文件；
方言专属的事实（sql.js 的 `numeric` 只有 double 精度、`COUNT(*)` 的类型）留在 `database-runtime.test.ts`。

需要 Bun 与 workspace 依赖；没有这两样时不能执行测试或构建，在 182 已安装 workspace 依赖的环境以本包目录为工作目录执行：

```bash
bun run typecheck
bun run test
```

交付时记录实际环境、命令和结果。两方言的 SQL 执行与事务回滚已由 `dialect-parity` 覆盖；
**未覆盖**的是 sql.js 的文件持久化（`close()` 后重开）与 sql.js 的 decimal 存储精度
（后者是驱动的 double 限制，不是本包可选的事）。未执行时明确标记未验收。
