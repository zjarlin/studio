# 系统岗位包

包名 `@zjarlin/system-post-ui`（历史名带 `-ui`，现在同时承载后端半边，包名保持不变以免与
`ui/package.json`、后端菜单 `component`、`pages.ts` 的既有接线脱钩）。

## 前端页面

`frontend/views/system/post/index.vue` 已是 `<MetaTable code="system_post">` 的薄壳：
搜索栏、表格列、新增/编辑表单、分页与权限位都来自 `runtime_resource: system_post` 的登记；
读走 `/runtime-crud/system_post/page`，写经 `option.writePath` 落到 `/system/post/*`（不绕过业务写侧）。
页面文件只保留登记表达不了的导出与批量删除（`#toolbar` 作用域给搜索条件与勾选行）。

职责：岗位（`system_post`）的**读取、维护**与岗位页。对应 Kotlin
`studio/lib/system/foundation` 的 `site.addzero.biz.system.post`（`PostController` 22 行 +
`PostService(Impl)` 19 行 + `PostExcelExportImpl` 42 行 + `audit-model` 的 `Post` 实体 47 行）。

## 为什么这个包只有一层 CRUD

`PostController` 在 Kotlin 侧是**纯** `CrudController<Post>` + `ExcelController<Post>`：
没有 `PostServiceImpl.findPage` 之类的覆盖、没有树能力（契约里 `tree` 是 `null`）、
没有 `MenuOverrides` 那种 CRUD 生命周期 SPI。因此 TS 侧不需要「岗位专属业务逻辑」，
要复刻的是平台通用实现 `PersistentCrudOperations` 在岗位这张表上的可观测行为。
**这与角色、部门都不同**，那两处各有一批手写方法。

## 后端半边（`backend/`）

十六个路径、十七个「方法 × 路径」（`list-by-condition` 的 GET 与 POST 是两条独立路由）：

| 端点 | 方法 | 服务 | 入参 | 语义 |
| --- | --- | --- | --- | --- |
| `/system/post/simple-list` | GET | `PostReadService.findSimpleList` | 五个条件参数 | 岗位全量；**无 ORDER BY** |
| `/system/post/list` | GET | 同上 | 同上 | 六个别名逐字节相同 |
| `/system/post/list-all` | GET | 同上 | 同上 | 同上 |
| `/system/post/list-simple` | GET | 同上 | 同上 | 同上 |
| `/system/post/list-all-simple` | GET | 同上 | 同上 | 同上 |
| `/system/post/list-by-condition` | GET | 同上 | 同上 | 同上 |
| `/system/post/page` | GET | `PostReadService.findPage` | `pageNo` / `pageSize` + 同一套条件 | `{list, total}`，`total` 是字符串；排序 **`id DESC`** |
| `/system/post/get` | GET | `PostReadService.findOne` | `id` | 查不到 `data: null`（不是 404、不是空对象） |
| `/system/post/list-by-condition` | POST | `PostReadService.findListByCondition` | JSON 条件对象 | **读语义**：条件覆盖全部标量（含 `id` / `createTime`），排序 `id DESC` |
| `/system/post/create` | POST | `PostWriteService.create` | 实体 JSON | `modifiedEntity`；`id` 可提交，否则发号 |
| `/system/post/upsert` | POST | `PostWriteService.upsert` | 实体 JSON | 有 `id` 且行存在则 PATCH，否则 INSERT；**两条分支都按 CREATE 阶段校验** |
| `/system/post/update` | PUT | `PostWriteService.update` | 实体 JSON | 返回受影响行数（0/1），不回实体 |
| `/system/post/delete` | DELETE | `PostWriteService.delete` | `id` | 连带删 `system_user_post`；不存在回 `false` |
| `/system/post/delete-list` | DELETE | `PostWriteService.deleteList` | `?ids=1&ids=2` | 去重后整批；**逗号不是分隔符** |
| `/system/post/export-excel` | GET | — | — | 注册但未实现：`reserved` → 404 `请求地址不存在` |
| `/system/post/get-import-template` | GET | — | — | 同上 |
| `/system/post/import` | POST | — | — | 同上 |

Excel 三条在 JVM 上是**存在**的（匿名 401），所以必须进路由表；实现要落 POI 那一层的
导入导出，与岗位语义无关，属于独立一轮工作。**不注册空实现**：回一个空 xls 与回 404
在前端是两种故障 —— 前者让人拿到「下载成功但打不开」的文件。

### 响应形状有两套，不要混

读侧（`simple-list` 一族 / `page` / `get` / `POST lbc`）：

```
id, createTime, updateTime, code, name?, remark?, sort?, status, status_dictText
```

- `null` 列**整个键不出现**（Jimmer `NON_NULL` 序列化）；空串 `""` 键在、值空。
- 契约 `MODEL:post` 没有 `fetchPaths`，`allScalarFields()` 不含关联，所以
  `updater` / `creator` **从不出现**。
- `status_dictText` 查 `system_dict_data` 里 `dictType = 'common_status'` 的真实行
  （`deleted = 0`），不是写死的 `{0: 关闭, 1: 开启}`；查不到写空串。

写侧（`create` / `upsert`）：

```
id, createTime, updateTime, updater, creator, <提交过的标量>, updaterId, creatorId, status_dictText
```

- `updater` / `creator` 是**裸 id 字符串**，`updaterId` / `creatorId` 是它们的 id 视图，
  两者同时出现 —— 与读侧「根本没有这四个键」是两份契约。
- 没提交过的列键缺失：`upsert {"id":4,"code":"user","status":0}` 的响应里**没有**
  `sort` / `remark`（库里明明是 4 / NULL）。`modifiedEntity` 是「草稿 ∪ 拦截器补的属性」，
  不是回读整行。
- `upsert` 新建分支**没有** `creator` / `creatorId`（`includeCreator = false`）。
- `status_dictText` 查不到字典时**整个键缺失**（读侧是空串）。
- `update` 只有受影响行数，没有实体。

### `PostVO`（`shared/index.ts`）与线上形状的差异

`shared/index.ts` 的 `PostVO` 是前端页面的既有形状（`id?: number`、`createTime?: Date`），
**与线上不一致**：编号在协议上是十进制字符串（Kotlin `BaseSnowflakeId` 与平台 Jackson 给
`Long` 装了 `ToStringSerializer`），snowflake 号段任何一次 `Number(id)` 都会丢精度。
这与 `DeptVO` / `RoleVO` 是同一处已知存量缺陷，改它要同时动页面与 `system-services`，
不在本轮范围。后端半边的响应类型是 `backend/model/post-model.ts` 的 `PostView`（`id: string`）。

## 目录结构（本包是 Kotlin 同构分层的样板）

```
backend/
├── controller/post-controller.ts   # @Single(ApiController)：routeKey + routeApp
├── service/post-read.ts            # @Single()：四个读端点的业务与投影
├── service/post-write.ts           # @Single()：五条写端点的契约校验与落库
├── model/post-model.ts             # PostView / PostPage / PostWriteView / PostConditions
├── di.ts                           # 前端 HTTP 适配器（HttpPostService）
└── index.ts                        # 后端唯一出口：Controller + 两个 Service + 模型类型
```

对应 Kotlin `generated/{controller,service,dto}` 的三个目录。没有 `repository/`：
Kotlin 的 `PostServiceImpl` 直接注入 `KSqlClient`，本包同样直接注入 ts-grm 的 `Db`
（收窄成 `PostDbConnection`），再造一层 `PostRepository` 只会把「哪张表哪个列」拆到两处。

## 装配方式

宿主（`backend-ts/src/app/assembly.ts`）**不再手工构造服务**：

```ts
await root.plugin(InversifyBackend)      // DI 容器地基
root.di.bindInstance(GRM_DB, grm.db)    // 端口绑定，必须早于下面的 get
// … `.modules` 里：
root.di.get(PostController).routeApp,
```

`PostController` 的构造参数 `@inject(PostReadService)` / `@inject(PostWriteService)`
由容器解析；两个 Service 各自的 `@inject(GRM_DB)` 指向宿主绑进去的那条 ts-grm 连接。
这是 Kotlin `@Single class PostController(override val service: PostService, …)` 的
一比一对照，宿主侧不再出现 `new PostReadService(db)`。

读侧另外进入 `SystemService`（`backend-ts/src/app/host/system-service.ts` 的
`readonly posts: PostReadService`），供不需要走 HTTP 的进程内调用方使用。它现在是
`ctx.di.get(PostReadService)` —— 与路由拿的是**同一个单例**，不再手工 `new`。

前端页面的服务实现仍在 `shared/api.ts`（`HttpPostService extends PostService`，第一行
import 的是 `@zjarlin/cordis-ext/frontend`，所以 `tsconfig.json` 把它排除在包内 tsc 之外，
由宿主 `ui` 的 `vue-tsc` 检查）。

## 双方言与零手写 SQL

`PostDbConnection` 只收 `Pick<DbConnection, 'dialect' | 'manager' | 'transaction'>`
—— 不给 `query`，就不可能出现「顺手写一条裸 SQL」。读写全部走
`@zjarlin/entity-model/backend` 的 `repoOf` + `QueryBuilder` 与 `system-api/backend` 的
`readRows` / `entityConditions`。这是本包的第一条设计约束（`system/area` 的三处手写 SQL
已经全部迁走，岗位从第一天起就没有）。

读侧一律 `select([])` + 显式 `addSelect(别名)` + `getRawMany()`：`find()` 的默认投影在
sql.js 上会把 `bigint` 交成有损 double。编号列写 `CAST(p.id AS TEXT)`，`ORDER BY` 写
**表限定的原始属性名**（`p.id` 而不是 `id`）—— 投影里 `id` 是文本别名，`ORDER BY id`
在两种方言里都会退化成字典序。

## 与 JVM 的差异（都已记账）

1. **`update` 无 id**：JVM 是 `SaveException$NeitherIdNorKey` 经 `StatusPages` 的 500 英文栈，
   TS 回 500 + `服务器内部错误`（中文）。
2. **`list-by-condition` 标量强转失败**：JVM 抛 Jackson 英文栈，TS 归一成中文 400。
3. **`updater: 1` 这类关联形状错误**：JVM 是 Jackson 英文栈 400，TS 是
   `请求参数 updater 格式错误`。
4. **反向引用检查未复刻**：`system_user_post` 指向已删用户时 JVM 整批 500，TS 不复刻
   （与 `role` / `menu` 同一处已知缺口）。

## 验证

```bash
# 包内（后端半边：投影、键序、条件、分页四分支、写侧五端点语义）
cd studio/packages/system/system-post && bun x tsc --noEmit -p tsconfig.json && bun test tests
# 实测：tsc exit 0；42 pass / 0 fail / 118 expect

# 宿主（协议层：匿名 401 先于请求体解析、405 空体、六别名逐字节相同、Excel 三条 404）
cd backend-ts && bun test tests/contracts/post.test.ts
# 实测：15 pass / 0 fail / 354 expect

# 宿主全量契约（确认 DI 装配未影响其它模块）
cd backend-ts && bun test tests/contracts
# 实测：234 pass / 0 fail / 5506 expect（15 文件）
```

期望值全部来自 182 上的 `scripts/probes/probe-post-jvm*.ts` 四个探针（`wt-jvm-post` 容器，
库 `wt_dept_cmp`，四行真种子）。**尚未**做的是 JVM ⇄ TS 的逐条对拍脚本
（`scripts/verify-post-parity.py`），因此台账里这个模块记「TS 已移植」而不是「已验证」。
