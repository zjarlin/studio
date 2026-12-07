# 元数据优先（生成链已退役）

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 元数据优先（生成链已退役）

**2026-11-13 起，本仓库没有代码生成器，也没有元数据编译器。** `build-tools/source-generation`、
`build-tools/dto-analysis`、`build-tools/web-ui`、贡献者机制（`META-INF/code-studio/contributor.json`）、
`code-studio refresh|sync|generate` 与 Studio 元数据后端（`StudioStarter`、`code_studio` schema、
10 个元数据页面）已整体删除；**2026-11-14 起脚手架 CLI 本身（`packages/common/cli`：`init` / `add app` /
`add library` / `generate pipeline`、admin-shell 与 desktop 宿主模板、npm 发布工作流）也已删除**，
新宿主以 `studio` 子模块手工接入。不要再新增、恢复或依赖编译期生成与工程脚手架，也不要写「等生成器补上」
这类与现状矛盾的说明。

- **界面一律走运行时元数据。** 给一张**已存在**的表做列表 / 查询 / 新增 / 编辑 / 删除页面，不写业务代码：
  往 `runtime_resource(code, definition)` 插一行，`definition` 是 **Avue 原生 `option`**（列、表单、按钮、
  查询、字典、`addDisabled` / `editDisabled` 都在 `option` 里），前端 `packages/common/infra/runtime-crud`
  按它渲染，后端 `packages/system/system-runtime-crud` 用 ts-grm 的 `Db` 拼参数化写入口。判据只有一条：表已存在、字段已存在 →
  登记元数据；不新增实体、不新增 Controller、不新增 Service、不改表结构。
- **每列的非展示信息放 `storage`。** `definition.option.column[].storage` 描述物理列名、类型、
  nullable 以及 `create` / `update` 是否可写；下发 `metadata` 时后端会剥掉它，并把它翻译成 Avue 的
  `addDisabled` / `editDisabled`。Avue 是整表单提交，所以**只读列必须被忽略而不是 400**。
- **只支持 PostgreSQL 与 SQLite**，`requireDialect` 只放行这两个方言，`db/migration` 与 `db/migration-sqlite`
  成对维护。新增一条资源 = 一条 Flyway 迁移（PG）+ 对应 SQLite 迁移。
- **后端领域代码一律手写。** 聚合不变量、跨聚合事务、授权决策、设备命令、调度算法、外部副作用编排、
  宿主适配直接写在 `packages/{biz,system,common}/<feature>/backend` 里，通过 Inversify 注入或 SPI 接入；
  不再有「编译器从元数据推导」这一层。
- **手写优先，元数据兜底判断顺序**：先看能不能用运行时元数据（只读/读写 Avue 资源）；不能覆盖的交互
  （装配画布、组态、向导、实时流）就写手写页面 + 手写 Controller。
- 历史 `generated/*.kt`（`iot-scada`、`iot-assembly`、`iot-alarm` 等 423 个文件）只存在于 Kotlin 冻结镜像里，
  本仓没有 Kotlin 源码；对应的 TS 包按普通手写源码维护，不需要「先补元数据」。
- 原 Kotlin `common/lsi` 的只读面落在 `packages/system/system-api/backend/lowcode-contract.ts`
  （`R__lowcode_runtime_contract_*.sql` 的只读解析器）；校验规则声明与元数据提供端 SPI 在
  `packages/common/infra-backend/entity-model/backend`。
  `R__` 快照是手工维护的 SQL 资源，写在本仓 `migrations/postgres/<包路径>` 与 `migrations/sqlite/<包路径>` 下。
- 修改 `runtime_resource` 契约（`definition` 结构、权限键、路由）时，必须同时补 `runtime-crud` 的
  后端 `bun test`（`packages/system/system-runtime-crud/tests`）与前端浏览器验收（`bun run --cwd ui test:runtime-crud:browser`）。
