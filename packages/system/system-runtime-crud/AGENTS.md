# 运行时 CRUD Agent 指南

## 适用场景与职责边界

对已有 PostgreSQL 或 sql.js 表提供运行时 CRUD。只允许受信后台登记资源；浏览器只提交资源编码与字段值，不能指定表或 SQL。本包不创建表、不维护迁移、不签发令牌、不创建 HTTP 服务，也不负责连接池与响应信封。

## 真实入口与依赖

本包尚未发布，以仓库路径 `packages/system/system-runtime-crud` 和 workspace 依赖使用。[backend/index.ts](backend/index.ts) 是 `.` 与 `./backend` 的公共入口，[README.md](README.md) 提供 API 表与最小接入示例。

- [backend/database-runtime.ts](backend/database-runtime.ts)：`RuntimeCrud` 实现、`RuntimeCrudApi` 契约，以及 `RuntimeCrudDbConnection`、`RuntimeCrudDbSession`、`RuntimeCrudDbQueryResult` 最小结构契约。
- [backend/decimal.ts](backend/decimal.ts)、[backend/long.ts](backend/long.ts)：精确数值规范化；不可先转为 JavaScript number。
- `@zjarlin/platform-db/shared`：复用字段推断、标识符校验与写失败分类，不重复实现驱动规则。
- `@zjarlin/platform-http/shared`：复用调用上下文与平台错误；认证上下文由宿主可信解析。

宿主传入已打开、方言为 `postgres` 或 `sqljs` 的连接，并提供 `runtime_resource(code, definition)` 登记表及目标业务表。`definition` 为 JSON 文本，包含 `code`、`table`、`id`、可选 `tenantColumn`、`permissions` 和 Avue 原生 `option`；本包只读登记表。运行时需支持 `structuredClone`、`crypto.randomUUID` 和 SQL `RETURNING`。

## 维护规则

`RuntimeCrud` 提供 `resources`、`metadata`、`page`、`create`、`update`、`delete`；数据库连接可结构化满足最小接口，无需复制驱动或引入私有驱动入口。

- 表、列、字段名必须通过标识符白名单，值必须参数化。
- 租户资源只取 `visitTenantId` 并在缺失时 403；不得回退主体 `tenantId`。跨租户访问授权由宿主负责。租户列不能登记为用户字段，查询与写操作均按访问租户限定。
- `storage.create/update=false` 的已登记字段随整表单提交时忽略；未登记字段拒绝。metadata 递归剥离所有层级的 `storage`，并转换成 `addDisabled/editDisabled`。
- 资源列表跳过损坏的登记定义，避免单条配置遮蔽其它资源；单资源调用仍会返回定义校验错误。分页 `total` 是精确十进制字符串，不能为了 JavaScript 方便转成 `number`。

新增或更新成功后，仅同时具备读取权限时返回完整行；否则只返回资源主键，不能让写权限隐式扩大为读权限。
- decimal 与 long 优先接收字符串；已经失真的 number 无法恢复精度。sql.js 的 decimal 数值存储精度需单独验收。
- 读回值必须与写入值同口径规范化：`long` 走 `longText()`（`canonicalLong()` + 按类型分层的校验错误），
  `decimal` 走 `decimalText()`。驱动原文（PG 字符串、sql.js `CAST(... AS TEXT)`）可能带前导零或已舍入，
  直接透传会让同一字段的读写表示法不一致。

## 生命周期与错误

宿主拥有连接与关闭生命周期，调用时必须传入当前上下文。读写事务由连接实现提交或回滚；文件持久化策略也由连接和宿主负责。本包不注册后台任务或全局状态。

未登录、无权限、资源或行不存在、参数非法、约束冲突分别使用 `authentication`、`authorization`、`notFound`、`validation`、`conflict` 平台错误，HTTP 层映射为 401/403/404/400/409。未知数据库异常必须作为内部错误继续上抛，由 HTTP 层映射为 500；不得包装成 `validation`。维护时保留既定错误文案，不把数据库实现细节写进响应。

## 验证与证据边界

[tests/canonical.test.ts](tests/canonical.test.ts) 覆盖数值边界；[tests/database-runtime.test.ts](tests/database-runtime.test.ts) 用记录连接检查权限、租户、递归 metadata 清洗、写接口最小返回、分页、精确计数、损坏登记隔离、字段白名单、只读字段忽略、错误映射、方言校验与 PostgreSQL 占位符转换。假连接不能证明 SQL 真能执行或数据能持久化。

需要 Bun 与 workspace 依赖；没有这两样时不能执行测试或构建，在 182 已安装 workspace 依赖的环境以本包目录为工作目录执行：

```bash
bun run typecheck
bun run test
```

交付时记录实际环境、命令和结果。还需分别通过真实 PostgreSQL 与 sql.js 检查占位符、RETURNING 列映射、事务回滚、Long/decimal 精度及文件关闭重开；未执行时明确标记未验收。
