# @zjarlin/system-runtime-crud

数据库表的运行时 CRUD 能力。资源定义由受信后台写入 `runtime_resource`，浏览器只按资源编码调用，不能选择表或注入 SQL。维护、扩展和宿主接入规则见 [AGENTS.md](AGENTS.md)。

## 公共 API

| 子路径 | 导出 | 说明 |
| --- | --- | --- |
| `.`、`./backend` | `RuntimeCrud` | CRUD 实现类，可注入 `RuntimeCrudApi` 契约 |
| `.`、`./backend` | `RuntimeCrudApi` | CRUD 宿主无关能力契约 |
| `.`、`./backend` | `canonicalDecimal`、`canonicalLong` | 小数与 64 位整数的精确规范化函数 |
| `.`、`./backend` | `RuntimeCrudDbConnection`、`RuntimeCrudDbSession`、`RuntimeCrudDbQueryResult` | CRUD 消费的最小数据库连接、事务会话与查询结果契约 |

`RuntimeCrud` 提供 `resources`、`metadata`、`page`、`create`、`update`、`delete`，通过 `RuntimeCrudDbConnection` 消费数据库参数化查询与事务，并使用 `@zjarlin/platform-http` 的调用上下文与语义错误。支持的数据库方言为 `postgres` 与 `sqljs`；宿主既有的数据库连接可结构化传入，无需依赖本包修改连接实现。

资源定义按 code 做进程内缓存。通过 `runtime_resource` 资源自身修改 definition 后，事务提交会主动回写缓存；
宿主若绕过运行时 CRUD 直接写登记表，必须在提交后调用 `RuntimeCrud.clearCache(code)`，否则新字段不会立即生效。

```ts
import {
  RuntimeCrud,
  type RuntimeCrudDbConnection,
} from '@zjarlin/system-runtime-crud/backend'

const runtime = new RuntimeCrud(db satisfies RuntimeCrudDbConnection)
const resources = await runtime.resources(context)
```

## 资源约束

资源定义包含 `code`、`table`、`id`、可选 `tenantColumn`、`permissions`、`menu` 与 Avue 原生 `option`。列上的 `storage` 可声明 `column`、`type`、`nullable`、`create`、`update`；它不会出现在 metadata 响应里。资源列表和 metadata 会返回 `metadataEditable`，表示当前调用方是否能修改 `runtime_resource.definition`。

`menu` 用于运行期菜单遍历：`name`、`path`、`parent`、`icon`、`sort`、`visible`；缺省时从 `option.title`/`code` 推导。运行期资源页面统一是普通 Avue 增删改查；现有「视图管理」保留独立的树形菜单管理页面。

`storage.create` / `storage.update` 是写入白名单，metadata 会转换成 `addDisabled` / `editDisabled`。查询与写入只接受已登记字段，表名、列名先通过标识符白名单校验。租户资源要求调用上下文显式提供 `visitTenantId`；服务端只用这个访问租户填充和限定查询、写入、更新与删除。

metadata 会递归剥离所有层级的 `storage`，包括子表列。资源列表会跳过损坏的登记项，其它可用资源仍可列出；直接访问损坏资源时仍返回明确的校验错误。分页 `total` 使用精确十进制字符串，避免大表计数越过 JavaScript 安全整数后失真。

新增或更新成功后，调用方同时具备资源读取权限才返回完整行；仅有写权限时只返回资源主键，避免写接口扩大读取边界。

## 生命周期与错误

本包不创建或修改业务表，目标表和列必须预先存在。资源登记表为 `runtime_resource`。`RuntimeCrudDbConnection` 背后的连接与关闭由宿主负责。

未登录、无权限、资源或行不存在、参数非法、数据库约束冲突分别暴露为 `401`、`403`、`404`、`400`、`409` 语义错误；宿主 HTTP 适配层负责最终状态码映射。未知数据库异常保留为普通内部错误，由 HTTP 层按 `500` 处理，不会被误报成参数错误。

## 测试覆盖

`tests/canonical.test.ts` 固定 decimal/long 的精确文本规范化与范围边界；`tests/database-runtime.test.ts` 使用可记录的 `RuntimeCrudDbConnection` 检查权限失败顺序、租户注入、分页与排序参数、精确计数、损坏登记隔离、字段白名单、只读字段忽略、递归 metadata 清洗、写接口最小返回、错误映射、方言校验、写入参数及 PostgreSQL 占位符转换。这些单元测试不替代 PostgreSQL/sql.js 的真实方言验收。

读回值走和写入值同一套规范化：`long` 经 `canonicalLong()`（驱动返回 `'0000000000000000001'`
归一为 `'1'`，已失真的 `number` 与非法词法按类型报校验错误），`decimal` 经 `canonicalDecimal()`。
不要把驱动原文直接透传给前端 —— 否则同一个字段「刚写进去的」和「读回来的」是两种写法。

合计 30 个用例、102 个断言，在 182 `ts-bun-dev` 执行结果 `30 pass / 0 fail`、
`bun x tsc --noEmit -p tsconfig.json` 退出码 0。

## 依赖与验证

运行期依赖 `@zjarlin/platform-db` 与 `@zjarlin/platform-http`。本包通过 workspace 源码使用，连接由宿主提供。`storage.create/update=false` 的已登记字段在写入时忽略，未登记字段拒绝。

本机只编辑和静态核对。在 182 已安装 workspace 依赖的环境，以 `packages/system/system-runtime-crud` 为工作目录执行：

```bash
bun run typecheck
bun run test
```

假连接单元测试不能证明 PostgreSQL/sql.js 的 SQL 执行、事务回滚和文件持久化。真实双方言验收仍需分别进行，尤其是 sql.js decimal 存储精度与 Long 投影列映射；未执行前不能声称已支持完整运行链路。
