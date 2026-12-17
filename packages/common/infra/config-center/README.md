# 配置中心

`@zjarlin/config-center` 提供运行期配置中心的共享契约和后端 `getEnv(key)` 端口。
环境键值写入现有 `infra_config` 表，使用 `category = 'env'`；管理页复用
`system-foundation` 的 `/infra/config` CRUD，不另建配置表。

## 管理页（设置中心 →「配置中心」）

管理页正文在 `frontend/management/ConfigCenterManagement.vue`，页面服务端口与 HTTP 默认实现分别在
`shared/index.ts`（`ConfigCenterManagementService`）与 `shared/api.ts`
（`HttpConfigCenterManagementServiceImpl`，由 `./di` 导出）。

同一入口下的「数据库连接」页也在本包：正文 `frontend/database-connection/ConnectionSettings.vue`，
端口与路径 `DatabaseConnectionService` / `DATABASE_CONNECTION_PATH` 在 `shared/index.ts`，
HTTP 实现 `HttpDatabaseConnectionServiceImpl` 在 `shared/database-connection-api.ts`；后端半边
（覆盖文件、部署事实、三条端点）在 `backend/connection/`。

页签接入不在本包：token 与消费方（`SettingsDrawer.vue`）都在 `@zjarlin/layout`，
所以注册动作由 layout 的 `SettingsTabsCompiletimePlugin` 完成
（`frontend/shell/settings-tabs.ts`，异步 import 上面两个 `.vue` 入口）。
本包不反向依赖 `@zjarlin/layout` —— layout 已经依赖本包，反向引用会成包级环。

分组是**展示层**，不落库：`infra_config.category` 固定是 `env`，它是后端 `listEnv()`
的筛选条件，改成「数据库」「认证」会让这些行不再被运行期配置读取。页面按键名前缀
（`DB_*` / `JWT_*` / `MINIO_*` / `IOT_*` …）派生分组，认不出的键落进「其它」；
规则只有一份，在 `frontend/management/config-groups.ts`，同一条记录的分组永远可由键名复算。

- `GET /system/config-center` 复用数据库连接页的宿主租户超管授权与账号复核。启动时在应用覆盖之前，
  从注入的 `Env` 按宿主和已装载包的 schema 以及公开部署键提取内置值。不会返回整个进程环境，
  不会将内置值写入数据库。部署环境未提供的前端构建键不展示。
- 目录按 `listEnv()` 的顺序合并可见覆盖行，保留动态键和显式空值。首次编辑走新增，后续按 id 更新；
  「恢复内置」删除可删除的覆盖行，不改 `.env`。启动时合并进 `Env` 的键仍需重启后重新读取；
  每次请求直接读 `ConfigCenterService` 的动态配置（如 Pi Agent 的 `PI_*`）保存后立即生效。
- 引导键与构建键只读。敏感项（密码、密钥、数据库连接串等）允许编辑，但目录只返回 `masked` /
  `configured` 与空值，不回显旧值；已有行编辑时留空表示保留旧值（更新请求不带 `value`），
  输入新值才覆盖。该脱敏仅适用于目录接口，不改变旧 `/infra/config` CRUD 的响应契约。

配置项统一包含：

- `key`：环境键，例如 `DB_HOST`、`SQLITE_LOCATION`、`MINIO_ENDPOINT`、`STORAGE_PATH`
  （前两个是宿主引导期键；`MINIO_*` / `STORAGE_PATH` 由 `@zjarlin/system-file-ui` 自注册）；
- `value`：字符串值。后端业务代码优先注入 `Env` 后写 `env.get('KEY')`（编译期补全）；
  运行期才知道名字的键用 `getDynamic()`，或在确有「按键查询」语义时用
  `ConfigCenterService.getEnv(key)`。宿主启动时用 `listEnv()` 一次取全量
  （新增一个键不需要改宿主代码）；
- `description`：映射到旧协议的 `remark`；
- `deletable`：是否允许物理删除。历史行默认不可删，新建行默认可删。

共享契约只导出**引导期**（连库 / 迁移之前就要读到）的标准键：`DB_DIALECT`、`DATABASE_URL`、
`DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD`、`DB_SCHEMA`、`SQLITE_LOCATION`、
`DB_SETTINGS_FILE`（`CONFIG_CENTER_BOOTSTRAP_ENV_KEYS`）。对象存储 / 认证 / IoT 的键**不在这里**：
它们由各自的包在 `backend/environment.ts` 自注册（见下文）。**合并**进程环境与配置中心是宿主的
`Env` 的职责（`applyConfigCenterRuntime` 以进程环境为基底原地覆盖）；`getEnv(key)` 只回答
「库里配了什么」，没有这一行就返回 `undefined`，不回退 `process.env`。

数据库连接有启动依赖：第一次连接业务库前只能使用构建目标和 `.env` 提供的引导值。
连接成功后配置中心覆盖运行期环境；数据库连接键不能在当前连接池上热切换，宿主首次连接仍依赖 `.env`/部署引导。

`listEnv()` 与 `getEnv()` 的差别只在「取几条」：前者一次 `SELECT category = 'env'` 的可见行，
后者从同一批结果里取单键（缺键与缺表都是 `undefined`）。宿主用 `listEnv()` 把配置中心当作
**全量覆盖源**，因此配置里的键名不需要预先登记在 TypeScript 里；连接 / 迁移 / 监听这类
引导期键由宿主自己挡回（并记一条 warn），不在本包判断。

后端配置的**键与类型来源**仍在配置中心，但**每个键由拥有它的功能包自己注册**（不需要代码生成）：

- `shared/registration.ts` 只有空注册表 `EnvironmentRegistry` 与 `EnvironmentKeysSchema`。
  **config-center 不认识 `JWT_SECRET` / `NOTE_VAULT_KEY` / `PLC_TIMEOUT_MS`** —— 这些键属于
  各自的功能包，只有那个包知道合法词表、何时必填、缺省语义。
- `shared/environment/config.ts` 的 `HostEnvironmentSchema` 只登记**宿主自己**按名字读的键：应用身份、
  监听 / 路由、数据库连接、宿主租户、日志。功能包的键不在这里（例如管理员初始密码
  `ADMIN_BOOTSTRAP_PASSWORD` 属于 `@zjarlin/system-auth`，宿主只是把它原样交给门禁）。
- 每个功能包在自己的 `backend/environment.ts` 里做两件事，同一个文件：
  1. `registerEnvironment('<包名>', schema, { derived?, startupOnly? })` —— 运行期注册；
  2. `declare module '@zjarlin/config-center/shared/registration'` —— 编译期声明合并。
  于是 `env.get('JWT_SECRET')` 有补全与精确类型、写错键名是编译错误，**没有生成物**。
- **装包 = 注册键**：包的 `backend/index.ts` 与 `backend/controllers.ts` 都副作用 import 自己的
  `environment.ts`（生成物直接 import `controllers`，会绕过 barrel），宿主不维护包名清单。
  例如 `@zjarlin/system-agent-ui` 在 `backend/environment.ts` 自注册 `PI_BASE_URL` / `PI_API_KEY` /
  `PI_MODEL`（均为可选运行期键），管理页按 `PI_` 前缀归入「智能体 / Pi」组，
  `PiAgentRuntime` 每次 `open()` 直接读 `ConfigCenterService.listEnv()`。
  注册按包名幂等；同名键被两个包（或与宿主核心键）声明时**当场抛错**，不静默覆盖。
- `shared/environment/env.ts` 提供同一个 `Env` 契约的三种**多态实现 bean**：`BunEnv`（`Bun.env`）、
  `RuntimeEnv`（配置中心 / 覆盖文件 / 契约夹具）、`ViteEnv`（`import.meta.env` 的 `VITE_*`）。
  组合根选一个绑到 `backend/host-env/env.ts` 的 `ENV` token；业务读取点不 import 任何一个工厂。
- `shared/environment/runtime-config.ts` 仍提供 `OpenRecord<TKnown>`、`configBoolean` / `envValue` /
  `envPositiveInteger` / `envFlag` 与 `ConfigCenterEnvReader`；未登记的键走
  `env.getDynamic('DYNAMIC_KEY')`（`Scalar | undefined`），已知键仍然走 `env.get(...)`。
- **没有默认值**：schema 里没有 `.default()`，缺必填键时 `get()` / `validate()` 当场报错，
  读取点不写 `??` 兜底。**派生 ≠ 默认值**：`DB_NAME` / `DB_USER` / `SQLITE_LOCATION` /
  `DB_SETTINGS_FILE` 由 `APP_ID` 派生（`HOST_DERIVATIONS`），JWT 天数 → 秒数由 `@zjarlin/system-auth`
  自己注册（`overridesExplicit: true`，天数优先）；派生输入缺失同样抛错。
- **启动期键由拥有者声明**：宿主的连库 / 迁移 / 监听键在 `HOST_STARTUP_ONLY_KEYS`；功能包的
  启动期键（例如 `ADMIN_LOGIN_PASSWORD_OVERRIDE`）在该包的 `registerEnvironment(..., { startupOnly })`
  里，配置中心覆盖时一并挡回。
- 配置中心覆盖用 `applyConfigCenterRuntime(env, center)`：全量读取 → 启动期拒绝清单（含各包声明）
  → 写回**同一个** `Env` 实例（已注入的读取点立即看到新值）。

桌面产物固定 SQLite，Web 产物固定 PostgreSQL。
