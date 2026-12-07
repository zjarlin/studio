# 验证与证据边界（逐用例台账）

> 从包根 `AGENTS.md` 迁出：命令、每个测试文件对照的 Kotlin 场景、只有真 PostgreSQL 才现形的回归钉。

本包没有自己的 `node_modules`，`tsc` 与 `bun` 都借宿主 workspace 的那一份（**用 `./node_modules/.bin/tsc`，不要 `bun x tsc`**）。需要 Bun 与数据库的用例在 182 执行：

```bash
cd /w/studio/packages/system/system-user && ./node_modules/.bin/tsc --noEmit -p tsconfig.json
cd /w/backend-ts && bun142 test ../studio/packages/system/system-user/tests
cd /w/backend-ts && bun142 test tests          # 含 tests/contracts/{menu,dept}.test.ts
```

- `tests/service.test.ts` 跑**真 sql.js 连接**，逐条对照 Kotlin `MenuCatalogPersistenceTest` 六个场景
  （认领旧 ID 与授权、换包接管、重复行合并、有孩子的重复行不动、移除只停用、重装保留覆盖、reset）。
- `tests/catalog.test.ts` 对照 `MenuCatalogTest` 的校验顺序与逐字文案。
- `tests/route.test.ts` 覆盖鉴权顺序、`NOT_HANDLED`、载荷形状错误与 `id` 解析；
  `menuIdOf` 的 2^53 边界有意义，别把它改成 int32。
- `tests/dept-read.test.ts` 跑真 sql.js，夹具逐字照抄 182 真库的 12 行部门 + 1 行 admin
  （`tests/support/dept.ts`）。断言里的 `10 行 / 9 行 / 3 行` 与 JVM 探针是同一个口径，
  换一份自造夹具就等于换了一套期望值 —— 「测试全绿但线上分叉」的经典来源。
- `tests/dept-hierarchy.test.ts` 是纯逻辑（分组、剪枝、成环、环校验），**完全不碰库**：
  真库里不存在的历史脏数据（孤儿、成环、`name` 为 null）在这里构造才有意义。
- `tests/role-read.test.ts` 跑真 sql.js，夹具逐字照抄 182 真库的 4 行角色 + 3 行菜单 +
  `role_menu_mapping`（`tests/support/role.ts`）。断言里的 `4 行`、`11 / 204 / 0 / 37 条授权`、
  `?name=管理` 回 `1,3` 与 JVM 探针同一个口径。**`menus` 的期望值必须现取不写死** ——
  它服从存储的物理顺序，PG 与 SQLite 不同（见维护规则里那条）。
- `tests/dept-write.test.ts` 跑真 sql.js，52 条：契约校验的属性次序、`modifiedEntity`
  的键集与键序、`parent` / `parentId` 的「后出现的赢」、`children` 的三种 500、
  `data` 的行数算法（0/1/2/7/8）、`UPDATE` 阶段的 `null` 折叠、级联删用户与整批回滚，
  以及两组**只有真 PostgreSQL 才现形**的回归钉：`withWriteContext` 的三列覆盖
  （`tenant_id` / `updater` 恒取上下文、`creator` 反过来不被覆盖，`creatorId` 等平铺
  形态同权）与写响应快照的时间戳格式（`Date` → `yyyy-MM-dd HH:mm:ss`，直接测导出的
  `snapshotOf`，因为 sql.js 永远只给文本）。
  契约**不手写**：`tests/support/lowcode.ts` 从 Flyway 迁移里读出 `MODEL:systemDept` 的真 JSON。
- `tests/menu-write.test.ts` 跑真 sql.js + 真契约（`support/lowcode.ts` 从 Flyway 迁移里
  读 `MODEL:systemMenu`），34 条：四个必填按契约属性序报、`parent` 链的 `data` 与写库范围
  （含「两层 id-only 是 2」「非末端层只给 id 也整行写」）、`children` 三种 500 的次序与
  「空集合不是跳过」、`MenuOverrides.record` 的触发时机、请求体通道七组。
- `tests/menu-tree-write.test.ts` 跑真 sql.js + 纯逻辑，23 条：`dropType` 先于一切、
  `source` 先于 `target`、`move inner` 到 `0` 不是归根、`NULL` 与 `0` 不同层、
  重排把整层压成 `1..n` 且顺序没变也照写、两条树端点的 metadata 落点。
- `backend-ts/tests/contracts/menu.test.ts` 与 `dept.test.ts` 同一套分层：十二条写端点
  全注册（空体走 400 旧信封而不是 404）、方法与鉴权次序、目录同步的物化与幂等。
- `backend-ts/tests/contracts/dept.test.ts` 走真 sql.js + 完整 HTTP 装配，证明的是
  协议层：六个别名逐字节相同、`page` 四分支、`POST lbc` 的四种请求体边界、参数文案、
  租户与准入，以及写侧五端点已注册（不再 404）+ 方法不对仍 405 + 匿名 401 先于读体 +
  `receiveText()` 不看 `Content-Type` + 契约快照缺失是 500。
  与功能包那一份**不重复**——那边看不到信封与鉴权顺序。
- `backend-ts/tests/contracts/role.test.ts` 同一套分层，31 条用例。它专门钉住三件功能包
  层看不见的事：GET 版 `list-by-condition` 与 POST 版同路径不同方法（行序相反）、
  `page` 与 `/list` 对同一参数名的相反语义、以及**匿名请求一律 401**（含未迁移的写侧
  与未知子路径）。
- 真 PostgreSQL 的端到端（三个 REST 端点 + 幂等 + 覆盖捕获 + 空声明停用 +
  测后清理回 `system_menu` 951 行 / `system_menu_metadata` 0 行）只在
  `docs/features/ts-backend-migration/migration-ledger.md` 的记录里有证据；探针是
  `/w/probe/e2e-menu-pg.ts` + 容器内 `/tmp/run-menu-pg.sh`。**sql.js 单测不能证明 PG 能执行**。
