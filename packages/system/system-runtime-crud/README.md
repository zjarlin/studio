# @zjarlin/system-runtime-crud

数据库表的运行时 CRUD 能力。资源定义由受信后台写入 `runtime_resource`，浏览器只按资源编码调用，不能选择表或注入 SQL。维护、扩展和宿主接入规则见 [AGENTS.md](AGENTS.md)。

## 公共 API

| 子路径 | 导出 | 说明 |
| --- | --- | --- |
| `.`、`./backend` | `RuntimeCrud` | CRUD 实现类，可注入 `RuntimeCrudApi` 契约 |
| `.`、`./backend` | `RuntimeCrudApi` | CRUD 宿主无关能力契约 |
| `.`、`./backend` | `canonicalDecimal`、`canonicalLong` | 小数与 64 位整数的精确规范化函数 |
| `.`、`./backend` | `RuntimeCrudDbConnection` | CRUD 消费的最小连接能力（`Pick<Db, 'dialect' \| 'connection' \| 'transaction' \| 'pages' \| 'pagesIn' \| 'queries' \| 'queriesIn' \| 'inserts' \| 'insertsIn' \| 'updates' \| 'updatesIn' \| 'deletes' \| 'deletesIn' \| 'useDescriptors'>`；`connection` 只为表结构内省而开） |
| `.`、`./backend` | `runtimeCrudRouteApp` | `/admin-api/runtime-crud/**` 八端点（六个 CRUD + `/tables` 与 `/registration/draft` 两条登记入口；`defineRouteApp` → `new Elysia()`） |
| `.`、`./backend` | `registrationDraftOf`、`registrationProblemsOf` | 零代码登记的判据：表结构 → `definition` 草案；草案/登记 → 一组问题（纯函数，不落库） |
| `.`、`./backend` | `RuntimeCrudIdGenerator` | 宿主主键发号器：`next(): string`，只在「long 主键 + 登记 `storage.generate: true` + 客户端未提交」时被调用 |

`RuntimeCrud` 提供 `registrableTables`、`registrationDraft`、`resources`、`metadata`、`page`、`create`、`update`、`delete`，库访问走
`@zjarlin/tgm-ext`（ts-grm）的**描述符端口**，并使用 `@zjarlin/platform-http` 的调用上下文与语义错误。
支持的数据库方言为 `postgres` 与 `sqlite`（sql.js）；宿主传的是 ts-grm 的 `Db`（收窄成上面的 `Pick`）。

## 零代码登记：`/tables` 与 `/registration/draft`

「不写一行代码就有一张表的页面」这条路上，最后一米是**登记**：用户知道表名，但不知道
`definition` 里那三十个键该怎么填。填错的方式又都很安静 —— 实测（`wt_fresh_probe`）：

| 写错 | 之前 | 现在 |
| --- | --- | --- |
| 列名拼错（`ghost_col`） | 登记 200 → 第一次 `page` 500 | 登记 **400** 并说出哪一列 |
| 库生成列登记 `storage.generate: true` | 登记 200 → 第一次 `create` 500（PG 的 `428C9`） | 登记 **400** 并说出改法 |
| 复合主键 / 无主键表 | 挑一列当主键 → 静默写错行 | `registrable: false` + `reason`，草案里一条 `error` |
| `tenant_id` 当普通字段 | `page` 返回**全部租户**的行 | 自动识别成租户列（不进字段、不进响应、按访问租户限定） |
| 主键**就是** `tenant_id`（`iot_scada_state`） | 报「主键必须登记成字段」—— 而照做会 400 | `tenant-column-is-key`：这张表表达不了运行期资源模型 |
| 主键是 `bigint` 且库不发号（`iot_interaction_instance`） | 草案给 `create: true` → 第一次新建 409 | `create: false` + `generate: true`（宿主发号器补） |

`registrable` 与草案的 `error` 是**同一份判据**（`registrationProblemsOf()`）：清单说「能」，
草案就一定提交得过去；`reason` 就是那条 error 的原文。

```
GET /runtime-crud/tables
→ { tables: [{ table, code?, registered, registrable, reason?, columnCount, keyColumn }] }

GET /runtime-crud/registration/draft?table=iot_notify_group
→ { code, definition, schema, excluded: [{ column, reason }], problems: [{ code, severity, message, column? }] }
```

草案**故意**不写 `menu` 与 `option.column[].search`：那两样是业务决定。

草案的 `code` 与 `definition` **形状不同**：`definition` 是对象，而
`runtime_resource.definition` 那一列是 `text`。要提交给
`POST /runtime-crud/runtime_resource/create` 必须自己
`JSON.stringify(definition)` —— 放在
`{ code, definition: JSON.stringify(definition) }` 里原样传递会回 400
`definition 必须是字符串`。已退役的「数据表登记」页曾在前端
`HttpRuntimeRegistrationService.register()` 里这么做；现在由「元数据管理」页的
结构化编辑器提交同一形状的 `{ code, definition }`。

## 主键位宽：64 位才由宿主发号

`storage.generate: true` 的语义是「客户端提交不了、库也不发号，请宿主发号器补」，
而宿主发号器给的是 **19 位雪花号**。`tgm-ext` 的 `storageTypeOf()` 把
`smallint` / `integer` / `bigint` 都归成 `long`（写入侧只有「64 位整数」一条校验），
所以位宽必须单独判：

| 主键列 | 草案 | 真实写入 |
| --- | --- | --- |
| `bigint`、库不发号、无默认值 | `create: false` + `generate: true` | 宿主补号 → 200 |
| `integer` / `smallint`、库不发号、无默认值 | `create: true`（客户端给值）+ `rules.required` | 客户端不提交 → 409；宿主补号 → **500**（`22003 out of range`） |

实测（`wt_fresh_probe`）：`system_area.id` 是 `integer`、主键、库不发号、无默认值。
改造前草案把它判成宿主发号，于是 `POST /runtime-crud/system_area/create {"type":1,"name":"x"}`
每次都 500 —— 而草案的 `problems` 里一条都没有。手写登记若仍是那个形状，
`registrationProblemsOf()` 现在报 `generate-on-narrow-integer`（error）。
`system_area` / `flyway_schema_history.installed_rank` 是这张库里的全部两张。

`permissions` 给的是四条**占位** `<code>:read` / `<code>:create` / `<code>:update` /
`<code>:delete`，不是空串 —— 空串在 `allowed()` 里恒假（在 `*:*` 与 `super_admin` 之前
就返回），于是「照草案登记」会得到一张**谁也访问不了**的表：登记 200、`/resources` 里
没有它、`metadata` 403。占位不会让表「默认对所有人开放」：权限点要经
`system_menu.permission` → `role_menu_mapping` → 用户才落到某个人身上，而本仓 14 条登记的
权限点在 `system_menu` 里一条都不存在（真库实测）。管理员只要在角色里建一条同名权限
就接管了它，也可以把它改成任意别的名字。

`permissions-empty` 那条 warning 仍然保留，但它现在只对**手写**登记生效（迁移里那几条
只读登记正是这个形状）——它的文案说清了「空串 = 连超管都不放行」。

**判据只有一份**（`registrationProblemsOf()`）：草案端点与真正写登记表时的
`validateResourceRegistration()` 都调它。改一处等于改两处，不要为某个调用点另写一份。

## 运行期描述符，而不是手写 SQL、也不是运行期模型

资源登记里只有**字符串**表名、列名与类型（低代码编辑器里人可以直接改），所以没有静态实体声明。
**也不能建模型** —— 两条硬约束：

1. `@ts-grm/core` 的 `ALL_MODEL_MAP` 是模块级 Map，`model(name, …)` 重名时抛
   `Duplicate models with same name`（实测 `dist/index.mjs:1151`），而编辑器每改一列就要换一次列集合；
2. `model()` 只收**一个**静态 `idKey`，登记允许的表形态里复合主键是可能的。

所以本包只登记**描述符**（`db.useDescriptors('system-runtime-crud', […])`），读走
`db.pagesIn()`、写走 `db.insertsIn()` / `updatesIn()` / `deletesIn()` 的 `returning` 变体：

| 关注点 | 谁负责 |
| --- | --- |
| 标识符引号 | `tgm-ext` 的 `DbStrategy`（来自连接，不复制判定表） |
| 占位符风格（`?` / `$n`） | `tgm-ext` 的 `PlaceholderStyle`（同上） |
| `bigint` 的 `cast(… as text)` | `tgm-ext` 的 `projectionOfDescriptor()`（按描述符的列类型推） |
| 分页 / 计数 / 排序 | `tgm-ext` 的 `PagePort`（`total` 恒为十进制字符串） |
| 写后读回 | `InsertPort.returning()` / `UpdatePort.returning()`（一条语句） |
| 写失败分类 | `classifyDbWriteFailureOf()`（穿过 `transaction()` 的翻译层） |

三条必须按这样写（都是实测过的坑，别改回去）：

1. **登记是「整组替换」**：`useDescriptors(owner, …)` 按 owner 换整组，所以每次变动提交**全量**
   （`republishDescriptors()`）。逐个编码登记会互相冲掉 —— 症状是「先打开的资源好好的、
   后打开的资源一存就把前一个弄没了」。
2. **disposer 按引用身份判，不按 owner 名删**：同一个 owner 会换好几轮，早先那轮的 disposer
   可能这时才被调到；按名删会把新登记整组摘掉。
3. **`numeric` 只进描述符、不进模型**：`prop.num(precision, scale)` 要两个精度位，
   描述符里没有位置存它们，`buildModelOfDescriptor()` 在建模型前显式拒绝。

描述符只在第一次真正要查库时登记（构造是同步的），所以一个从不查库的连接不会被改登记表。

**本包后端没有任何直接 `query()` 调用。** 登记表自身的读走 `db.queries('RuntimeResource', …)`：
它是**静态**表（由装配层 `registerGrmModels()` 注册），有模型，所以那条路与动态表那套描述符端口不同。

方言差异逐条实测后固定在 `backend/database-runtime.ts` 文件头，不要在别处各自判断：
`RETURNING` 两种方言都支持（迁移前那条「sql.js 不支持」是 **TypeORM 按驱动类型拦掉**的）、
`bigint` 必须 `CAST(... AS TEXT)`、`numeric` 不要 CAST、`datetime` 列在描述符里落成 `varchar`、
`LIKE` 要显式 `ESCAPE '\'` 且 PostgreSQL 侧用 `ILIKE`、`contains` 恒 `cast(列 as text)` 再比
（PG 上 `timestamp ILIKE text` 直接 `42883`）、排序必须带表名限定（否则解析到 cast 别名按字典序排）。

资源定义按 code 做进程内缓存。通过 `runtime_resource` 资源自身修改 definition 后，事务提交会主动回写缓存；
宿主若绕过运行时 CRUD 直接写登记表，必须在提交后调用 `RuntimeCrud.clearCache(code)`，否则新字段不会立即生效。

`GET /tables`（登记端点的第一步，页面已退役、端点保留）走 `tableSchemasOf()`：PostgreSQL 上是**一条**
`information_schema.columns` 查询再按表名分组，SQLite 上逐表 `pragma`。早先是逐表
`tableSchemaOf()`，本机 151 张表约 60ms 看着没问题，验收库在另一台机器上时每条往返
~26ms、158 张表实测 4.1–4.3s。**不要**为了「少写一条 SQL」把它改回逐表。

**多实例（仅 PostgreSQL）**：`/resources` 与 `/metadata` 前面会按 `REGISTRY_STAMP_TTL_MS = 1_000`
读一次登记表快照：`/resources` 与 `/metadata` 前面会按 `REGISTRY_STAMP_TTL_MS = 1_000`
读一次登记表快照（`code` + `definition` 原文，不是哈希；`input` → `textarea` 是等长改写），
与上一份不同就 `clearCache()` + 重发描述符。所以**另一个实例**改登记表，本实例 ≤ 1 秒可见，
不必重启，也不必手动 `clearCache`。同一时刻只有一条请求去读（TTL 不制造尖峰），读失败只跳过这一轮、
不把业务请求变成 500。sqlite 单机形态没有第二个写者，不探测。

```ts
import {
  RuntimeCrud,
  type RuntimeCrudDbConnection,
  type RuntimeCrudIdGenerator,
} from '@zjarlin/system-runtime-crud/backend'

// 第二个参数只在「long 主键、库侧没有 DEFAULT/sequence」时才需要：
// 那种主键客户端提交不了（`storage.create: false`），只能由宿主按自己的位布局补值，
// 所以登记里必须同时写 `storage.generate: true` —— 光凭 `create: false` 推不出来，
// 库自增主键（`orders.id`）也长这个样子。
const ids: RuntimeCrudIdGenerator = { next: () => legacyIdGenerator.next() }

const runtime = new RuntimeCrud(db satisfies RuntimeCrudDbConnection, ids)
const resources = await runtime.resources(context)
```

## 资源约束

资源定义包含 `code`、`table`、`id`、可选 `tenantColumn`、`permissions`、`menu` 与 Avue 原生 `option`。列上的 `storage` 可声明 `column`、`type`、`nullable`、`create`、`update`、`read`、`generate`；它不会出现在 metadata 响应里。资源列表和 metadata 会返回 `metadataEditable`，表示当前调用方是否能修改 `runtime_resource.definition`。

`menu` 用于运行期菜单遍历：`name`、`path`、`parentPath`、`icon`、`sort`、`visible`；缺省时从 `option.title`/`code` 推导。
`parentPath` 是**目录的绝对路径**（`/infra`、`/ops/monitor`），不是目录中文名 —— 旧的 `menu.parent` 已退役，
写侧 400、读侧按顶层（`registration.ts` 的 `menu-parent-name-retired` / `menu-parent-path-invalid`）。
运行期资源页面统一是普通 Avue 增删改查；现有「视图管理」保留独立的树形菜单管理页面。

`storage.create` / `storage.update` 是写入白名单，metadata 会转换成 `addDisabled` / `editDisabled`。
`storage.read` 是**另一条轴**（缺省 `true`）：`false` 表示这一列能写不能读 —— 口令、密钥这类列必须能提交，
但永不回显。它在三处同时生效：

| 位置 | 行为 | 为什么 |
| --- | --- | --- |
| `projectedPropsOf()` | 这一列不进 SELECT 投影 | 不取就不泄漏（脱敏成 `****` 仍泄漏长度与是否为空） |
| `normalizeRow()` | 连**键**都不产生 | `{ password: null }` 仍然是「这个字段存在」的信号 |
| `appendFilter()` / `orderBy` | 只允许**等值**（含批量等值 `__in`）；`__like` / `__gte` / `__lte` / 排序一律 400 | 那三个后缀是**逐字符二分**的探针，`orderBy` 把全序直接交出去 —— 不回显不等于读不到 |

第三条是 2026-12-03 补的（本轮缺陷）：前两条做对了，但 `?password__like=hu` 照样能问出
「前缀是不是 hu」、`?orderBy=password` 能配合翻页逐页读数，而列表页看起来完全正常。
等值这一档保留，是因为迁移前的 JVM 就这么用（`?password=hunter2` 回 200），
且它只回答「这个值在不在」，不给出前缀与顺序。

`metadata` 里该列**保留**（表单要能填），只是打上 Avue 的 `showColumn: false`，表格不给它留一列；
主键永远可读，因为它是 `rowKey`。
`storage.generate`（缺省 `false`）只对 `long` 主键有意义：`true` 表示「库侧不生成，请宿主的
`RuntimeCrudIdGenerator` 补值」。它**不**能从 `create: false` 推出 —— 那一句只表示「客户端提交不了」，
库自增主键（`orders.id` 是 `INTEGER PRIMARY KEY AUTOINCREMENT`）同样 `create: false`，
多补一个值会把主键从 `1` 变成雪花号，并且让「库生成」那条方言分支永远走不到。
`string` 主键没有这一位：一律 `crypto.randomUUID()`，与迁移前逐字一致。

查询与写入只接受已登记字段，表名、列名先通过标识符白名单校验。租户资源要求调用上下文显式提供 `visitTenantId`；服务端只用这个访问租户填充和限定查询、写入、更新与删除。

metadata 会递归剥离所有层级的 `storage`，包括子表列。资源列表会跳过损坏的登记项，其它可用资源仍可列出；直接访问损坏资源时仍返回明确的校验错误。分页 `total` 使用精确十进制字符串，避免大表计数越过 JavaScript 安全整数后失真。

### 列类型在 metadata 出口归一化

`column.type` 是**渲染词表**（Avue 只认 `input` / `textarea` / `dynamic` / `datetime` …），
`storage.type` 是**存储词表**（`string` / `long` / `decimal` / `boolean` / `json` / `datetime`）。
两套词表只共享 `datetime` 一个词 —— 登记 SQL 若把存储词表直接写进渲染位
（历史登记就是这么写的：`{"prop":"remark","type":"string","storage":{"type":"string"}}`），
Avue 的 `validateOption()` 会逐列打一条「未知字段类型」告警，`getComponent()` 还会退回默认分支，
列看上去能渲染、组件与格式化却不是登记人想要的那个。

`storage.type` 在解析阶段已经落成 `field.type`，所以渲染类型不必信任登记值，在 metadata 出口现算：
`long` / `decimal` / `string` → `input`（**刻意不用 `number`**：Avue 数字框提交 JSON number，
64 位整数与高精度小数一来一回就失真），`boolean` → `switch`，`json` → `dynamic`，
`datetime` → `datetime`。只改写「没写」与「写了存储词表」两种，合法的 Avue 类型
（`textarea` / `password` / `select` / `upload` …）与自定义组件名原样保留 —— 它们在存储侧一律是
`string`，按存储类型反推会丢掉「用哪个组件」这条唯一信息。

归一化必须走三处，漏一处那一处就照样告警：`option.column`、列的 `children.column`（子表列）、
`option.group[].column`（分组列）。这是照着 Avue `validateOption()` 的遍历范围来的 ——
它校验哪几批列，这里就收敛哪几批列。

映射函数是 `@zjarlin/tgm-ext/shared` 的 `avueTypeOf()` / `avueRenderTypeOf()`（与
`dbFieldTypeOf()` 互为反向），前端与后端取同一份。

新增或更新成功后，调用方同时具备资源读取权限才返回完整行；仅有写权限时只返回资源主键，避免写接口扩大读取边界。

## 生命周期与错误

本包不创建或修改业务表，目标表和列必须预先存在。资源登记表为 `runtime_resource`。`RuntimeCrudDbConnection` 背后的连接与关闭由宿主负责。

未登录、无权限、资源或行不存在、参数非法、数据库约束冲突分别暴露为 `401`、`403`、`404`、`400`、`409` 语义错误；宿主 HTTP 适配层负责最终状态码映射。

写失败的**三档**不要合并（JVM 的分档逐字沿用，`JdbcRuntimeCrud.transaction`）：

| 档 | 判据 | 回什么 |
| --- | --- | --- |
| `conflict` | PG `23` 类（`23505` 唯一 / `23502` 非空 / `23514` CHECK） | `409` 数据约束冲突 |
| `reference` | PG `23503` 外键 | `409` 数据约束冲突 |
| **库拒绝输入** | `isDbRejectionOf()`：PG `22` 类（`22001` 文本超长 / `22003` 数值越界 / `22007`·`22008` 时间 / `22P02`）、`42` 类（`42P01` 缺表 / `42703` 缺列）；sql.js 的 `no such table` / `no such column` 文案 | `400` 数据库拒绝该操作 |
| 内部错误 | 其余（连接类、程序缺陷） | `500` 服务器内部错误 |

前两档与第三档的差别不是状态码口味，而是**提示说什么**：冲突说「这个编码已存在」，
拒绝说「这一列的内容不被接受」。合并会把其中一种永远说不准。实测两端并排
（`wt_imp_jvm` / TS，`iot_simulator` 的 `description` 3000 字符、`createTime: "not-a-time"`、
一份指向 `no_such_table` 的登记）：修前 TS 三条全是 500，JVM 全是 400。

## 测试覆盖

`tests/canonical.test.ts` 固定 decimal/long 的精确文本规范化与范围边界；
`tests/database-runtime.test.ts` 在**真 sql.js 库**上断「库里留下了什么 + 返回了什么 + 抛了哪类错误」
（权限顺序、租户注入、分页排序、查询操作符、精确计数、字段白名单、只读字段忽略、递归 metadata 清洗、
写接口最小返回、错误映射、方言校验、描述符登记与摘除）；
`tests/dialect-parity.test.ts` 是**双方言对拍**：同一批输入在 sql.js 与 PostgreSQL 上必须给出同一份结果。

```bash
bun run test                                                    # sql.js 一侧，随时可跑
TS_PG_URL=postgresql://tst:tst@127.0.0.1:55432/tst bun run test  # 加上 PostgreSQL 一侧
```

对拍只放**必须一致**的语义。方言专属的事实（`numeric` 在 sql.js 上只有 double 精度、
`COUNT(*)` 一边给字符串一边给 number）留在 `database-runtime.test.ts`，搬进对拍会以「更精确」的形式假失败。

读回值走和写入值同一套规范化：`long` 经 `canonicalLong()`（驱动返回 `'0000000000000000001'`
归一为 `'1'`，已失真的 `number` 与非法词法按类型报校验错误），`decimal` 经 `canonicalDecimal()`。
不要把驱动原文直接透传给前端 —— 否则同一个字段「刚写进去的」和「读回来的」是两种写法。

`bun test tests` 在 `okm252`（Bun 1.4.2，sql.js 1.17，PostgreSQL 15.19）于 2026-12-05 复跑为
`68 pass / 1 skip / 0 fail / 206 expect`（`1 skip` 是 `dialect-parity` 的 PostgreSQL 一侧，
没给 `TS_PG_URL` 时的既有门控）；给 `TS_PG_URL` 后 `69 pass / 0 fail / 226 expect`，
`bun x tsc --noEmit -p tsconfig.json` 退出码 0。
用例数不是稳定数字：本包正在被逐条补用例，引用具体条数时以当轮输出为准，不要把它当作固定基线。

## 依赖与验证

运行期依赖 `@zjarlin/tgm-ext`（ts-grm 半边；`./backend` 是端口与写失败分类，`./shared` 只有
字段词表与标识符校验）、`@zjarlin/json-kit` 与 `@zjarlin/platform-http`。本包通过 workspace 源码使用，
连接由宿主提供。**本包不 import `typeorm`**（`grep -rn "from 'typeorm'" packages/system packages/biz --include='*.ts'` 零命中）。`storage.create/update=false` 的已登记字段在写入时忽略，未登记字段拒绝。

需要 Bun 与 workspace 依赖；不是每个 checkout 都装了这两样，在 182 已安装 workspace 依赖的环境以 `packages/system/system-runtime-crud` 为工作目录执行：

```bash
bun run typecheck
bun run test
```

两方言的 SQL 执行与事务回滚已由 `dialect-parity` 覆盖。未覆盖的是**文件持久化**（`close()` 后重开）
与 sql.js 的 decimal 存储精度（那是驱动的 double 限制，不是本包的选择）；未执行前不能声称这两项已验收。

## 一条入口，一个契约来源

REST（`runtimeCrudRouteApp`）直接消费 `RuntimeCrudApi`，本包是唯一契约来源。它们曾经分居两处 —— 实现在这里、
契约接口在 `@zjarlin/system-api`、REST 分支在 `system-api` 的 `legacy-app.ts` —— 于是「加一个运行时操作」
要改三个包的三份签名。

宿主装配长这样（`backend-ts/src/index.ts`）：

```ts
import { runtimeCrudRouteApp } from '@zjarlin/system-runtime-crud/backend'

const legacy = new LegacyHttpApplication({
  apiPrefix: config.API_PREFIX,
  contexts,
  modules: [runtimeCrudRouteApp(runtime) /* … 其它功能包的 RouteApp */],
})
```

### 动态段为什么不读 Elysia 的 `params`

`params.code` 对非法百分号是 `undefined`（实测 bun 1.4.2 + elysia），而旧协议回的是
`400 资源编码非法`。直接读 `params` 会让那条 400 静默变成「资源不存在」或 500，
所以处理器从转发请求的 URL 原文取第 3 段再自己解码 —— 与迁移前 `matchRoute`
的取值逐字等价。`tests/route.test.ts` 用 `%E0%A4%A` 与 `%zz` 钉住这条。
