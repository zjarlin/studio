# Config Center Agent 使用指南

## 职责边界

本包是「运行期应用配置」的唯一前端实现，供所有 Vue 3 + Vite 管理后台宿主复用。

本包同时自治提供配置中心 Cordis 插件：`./di` 导出注解注册的
`ConfigurationCenterCompiletimePlugin`。它使用宿主注入的启动参数和平台适配创建 `host:configuration`、
初始化运行期配置、监听会话修订并在 Fiber 卸载时释放资源。宿主只提供
`ConfigurationCenterInput`，不能再在 `ui/src` 里维护 `HostConfigurationRuntime` 或手工安装配置服务。

它做三件事：解析构建期变量、按超时拉一次后端配置、把结果按**白名单**收敛成稳定形状。
它**不做**：不 import `vue` / `element-plus` / 任何宿主代码（响应式由宿主自己决定）、
不判断「谁能看」（角色门控在宿主）、不写 localStorage、不发第二次请求。

**不要**在宿主里另写一份 `fetch('/system/app-config')` 或再实现一遍字段校验：白名单不一致时
会出现「后端改了 logo，这个主题生效那个主题不生效」这类无法复现的问题。

## 构建期 vs 运行期（改动前先看这条）

| 进 `VITE_*`（构建期） | 走后端（运行期） |
|---|---|
| `appId`、`basePath`、`dataMode` 等构建覆盖；公开启动默认值来自宿主的 `public/runtime-config.js` | 业务 `apiBase`、标题、logo、主题色、locale、页签/页脚、`login`、`devtools` |

判据是「浏览器发出任何请求之前是否必须已知，或者是否决定产物结构」。
新增字段时先问这句；答「否」就必须走后端，否则等于把运营改动变回发版改动。

## 管理页与数据库连接页都归本包，页签接入归 `@zjarlin/layout`

设置中心的两个实例级页签正文都在本包：

- 「配置中心」：`frontend/management/ConfigCenterManagement.vue`，服务端口 `ConfigCenterManagementService`
  在 `shared/index.ts`，HTTP 实现 `HttpConfigCenterManagementServiceImpl` 在 `shared/api.ts`
  并由 `./di` 导出；
- 「数据库连接」：`frontend/database-connection/ConnectionSettings.vue`，服务端口
  `DatabaseConnectionService` 与 `DATABASE_CONNECTION_PATH` 在同一个 `shared/index.ts`，
  HTTP 实现 `HttpDatabaseConnectionServiceImpl` 在 `shared/database-connection/api.ts`；
  `exports['./ConnectionSettings.vue']` 只给页签的异步 import 用。

**页签注册不在这里，也不在任何一个能力包**：token `SettingsTabContribution` 与消费方
`SettingsDrawer.vue` 都在 `@zjarlin/layout`，而 layout 依赖本包读 `appConfig` / `settings`。
按「token、实现、消费方同包」的判据，注册动作归 `layout` 的 `SettingsTabsCompiletimePlugin`
（`frontend/shell/settings-tabs.ts`），两个页签绑在同一个插件里注册 —— 历史上真实发生过
「只留一个页签，另一个页面从此没有入口」。后续加页签时先看正文该归哪个能力包，再把
`defineAsyncComponent` 的入口加到那个插件里。

**不要**在本包 import `@zjarlin/layout`：layout 已经依赖 config-center（设置抽屉读
`appConfig` / `settings`），反向引用会成包级环，两个包都不能独立安装。

## 分组是键名前缀，不是 `category`

`infra_config.category` 固定写 `env`，它是后端 `listEnv()` 的筛选条件；把它改成业务分类会让
运行期配置再也读不到那些行。管理页的分组只按**键名前缀**在 `frontend/management/config-groups.ts`
里派生（`DB_*` / `JWT_*` / `MINIO_*` / `IOT_*` …），认不出的键进「其它」。新增一组只改
那个文件；已有记录的分组永远可由键名复算，不需要迁移。

「下次启动」徽标只读 `CONFIG_CENTER_BOOTSTRAP_ENV_KEYS`；功能包的 `startupOnly` 只在后端
注册表里，浏览器加载本包 `frontend` 时拿不到，不能假装全量。

敏感键遮罩（`isSensitiveKey`）是肩窥防护，不是脱敏：值仍然经 `/infra/config` 下发到宿主租户
超管的浏览器。真实权限仍靠「仅超管可见」的页签判据与后端接口，不要把遮罩当安全边界。


## 目录

层根只留跨切片的装配入口（`frontend/di.ts`、`backend/index.ts`、`shared/index.ts`、`shared/api.ts`、`shared/settings.ts`）。
每件事进自己的目录；公开导出键不跟着物理路径改（`./host` 仍是 `./host`，文件在 `frontend/shell/host.ts`）。

| 目录 | 这件事 |
|---|---|
| `frontend/app-config/` | 构建期变量、拉一次 `/system/app-config`、白名单归一化。无 Vue。包根 `.` 指向 `index.ts`。 |
| `frontend/shell/` | 应用壳：偏好、`HOST_CONFIG` 门面、浏览器适配。 |
| `frontend/management/` | 配置中心管理页（环境键值浏览）。 |
| `frontend/database-connection/` | 数据库连接页。 |
| `backend/host-env/` | 进程 `Env` token、日志档位、配置中心覆盖插件。 |
| `backend/infra-config/` | 读 `infra_config`（`category=env` 与 `category=ui`）。 |
| `backend/connection/` | 数据库连接的服务端半边。 |
| `shared/environment/` | 环境键 schema、注册表、三种 `Env` 实现、动态键读取。 |
| `shared/database-connection/` | 数据库连接的 HTTP 默认实现。 |

不要在 UI 包或业务包里再包一层配置端口，也不要按物理路径 import（`declare module '@zjarlin/config-center/shared/registration'` 认的是导出键）。

## 真实依赖入口

- 裸入口与类型：`@zjarlin/config-center`（`frontend/app-config/index.ts`）。
- 插件入口：`@zjarlin/config-center/di`；由宿主依赖发现器显式导入，不扫描源码目录。
- 共享契约与 token：`@zjarlin/config-center/shared`，包括 `HOST_CONFIG`、`HOST_CONFIGURATION`、`CONFIGURATION_CENTER_INPUT`、
  `ConfigurationCenterInput`、`SettingsPersistencePort`、`ConfigurationCenterRuntime` 和 `ConfigurationCenterService`。
- 子路径：`@zjarlin/config-center/frontend/*`（例如 `frontend/app-config/env.ts` 供 `vite.config.ts` 复用同一套解析）。
- **消费端门面**：`@zjarlin/config-center/host`（`frontend/shell/host.ts`）是 `HOST_CONFIG` 的 live binding，
  导出 `appConfig` / `settings` / `settingsSaveState` / `resetSettings` / `reloadSettings` / `resolveAssetUrl`。
  页面包、布局包与登录包一律从这里读配置，等价于 Spring Boot 里 `@Autowired Environment`；
  不要在 UI 包（`ui-kit`）或业务包里再包一层配置端口。默认值只有一份：
  `createDefaultSettings()`（`frontend/shell/preferences.ts`），`createShellConfiguration()` 与门面 fallback 共用。
- `package.json` 的 `dependencies` 只放本包自身要 import 的三项：Cordis、`@zjarlin/cordis-ext`（插件地基）与 `zod`（`shared/environment/config.ts` 的 schema）；
  `@zjarlin/tgm-ext` 供后端 `DatabaseConfigCenter` 注入；其余（HTTP、Vue、logger…）一律走 peer。不产出 `dist/`（源码直出）。

## 契约

- 端点：`GET <apiBase><runtimeConfigPath>`，默认 `/system/app-config`，匿名可访问。
- 响应：**裸 JSON 对象**（也接受平台统一包络 `{ code, data, msg }`，取 `data`）。
  **包络必须按 `code === 0` 判定**，不能只看「有没有 `data` 键」：这块平台的鉴权失败与未知路由
  也回 HTTP 200 + `{"code":401,"data":null}`，只看 `data` 会把「端点没部署」误报成「远端配置已加载」。
- 键集合：由宿主传入的 `defaults` 决定。**漏写的键后端下发了也不生效**，这是有意的白名单。
- 类型不符（`showTagsView: "false"`）一律落回默认值，绝不让脏配置把整页搞崩。
- 失败语义：超时（默认 4000 ms）、非 2xx、响应体不是对象、包络 `code !== 0` → `source === 'fallback'`，
  `value` 全部是默认值，`load()` 不抛异常。宿主只负责 `console.warn`。

## 验证

```bash
node --test studio/packages/common/infra/config-center/tests/config-center.test.mjs
```

在仓库根执行；不依赖 `node_modules`。

## 后端环境键值

- `@zjarlin/config-center/backend` 注册 `DatabaseConfigCenter`，注入 `GRM_DB` 从 `infra_config(category = env)` 实现 `ConfigCenterService.getEnv(key)`。
- 同一入口还注册 `RuntimeConfigurationService`（`@Single()` + `@inject(GRM_DB)`）：读 `infra_config(category = 'ui')`
  并按 `id asc` 产出 `{ key: value }`，值按既有约定解码（`true` / `false` / `null` 字面量，`{` / `[` 开头解析
  JSON，其余原样字符串）。它是 `/system/app-config` 背后的**领域读取**；宿主只负责这条端点何时开、
  缓存多久、以什么 HTTP 形状返回。**不要**在宿主再写一份 `SELECT … category = 'ui'`。
- **配置键由拥有它的功能包自注册**（不建集中清单）：
  - `shared/environment/config.ts` 的 `HostEnvironmentSchema` 只登记**宿主自己**按名字读的键（`APP_*`、监听 / 路由、
    `DB_*`、`DEFAULT_TENANT_ID`、`LOG_LEVEL`）；`ADMIN_BOOTSTRAP_PASSWORD` / `ADMIN_USERNAME` /
    `JWT_*` 等属于 `@zjarlin/system-auth`，由该包自注册；
  - 每个功能包在 `backend/environment.ts` 调用 `registerEnvironment('<包名>', schema, { derived?, startupOnly? })`，
    并在同一文件 `declare module '@zjarlin/config-center/shared/registration'` 把 schema 类型合进
    `EnvironmentRegistry`。运行期注册负责校验，声明合并负责补全，**没有代码生成**；
  - **装包 = 注册键**：包的 `backend/index.ts` 与 `backend/controllers.ts` 都副作用 import 自己的
    `environment.ts`（生成物直接 import `controllers`）。宿主不维护包名清单；
  - 注册按包名幂等（HMR / 多入口）；同一键被两个包或与宿主核心 schema 同时声明时**抛错**，
    不静默让后者覆盖；`derived` / `startupOnly` 列出的键必须在本包 schema 里。
  - `env.get('JWT_SECRET')` 的补全与类型来自合并后的 `EnvironmentKeysOf`；缺键当场抛错，
    读取点不写 `??` 兜底。只有运行期才知道名字的键走 `env.getDynamic('KEY')`。
- `shared/environment/env.ts` 是同一个 `Env` 契约的三种实现：`BunEnv` / `RuntimeEnv` / `ViteEnv`，
  由组合根绑到 `backend/host-env/env.ts` 的 `ENV` token。读取点只依赖 `Env`，不 import 工厂。
  泛型 `TRegistry` 原样透传：功能包编译时只看到自己声明的键，宿主编译时看到它 import 到的那些包。
- 动态键仍由 `shared/environment/runtime-config.ts` 的 `OpenRecord<TKnown>`、`configBoolean` /
  `envValue` / `envPositiveInteger` / `envFlag` 读取；schema 的 `catchall` 语义保留在这些读取器上。
  配置中心覆盖走 `applyConfigCenterRuntime(env, center)`（全量读取 → 启动期拒绝清单 → 原地赋值）。
- **派生 ≠ 默认值**：宿主 `HOST_DERIVATIONS` 里 `DB_NAME` / `DB_USER` / `SQLITE_LOCATION` 由 `APP_ID`
  派生、`DB_SETTINGS_FILE` 由 `SQLITE_LOCATION` 派生；`JWT_*_TOKEN_SECONDS` 由 `@zjarlin/system-auth`
  注册自己的派生规则（天数优先）。派生输入缺失就抛错，读取点不写 `?? './data/...'`。
- **只读键不必填**：schema 里的可选键（`CORS_ALLOWED_ORIGINS`、`MINIO_*`、`TOKEN_VALIDATION` 等）
  用 `.optional()`。`validate()` 会把它们当「允许未配置」，但**非法值**仍然当场抛错。
  Windows 进程环境存不下空值（`$env:X = ''` 等于删除变量），所以 optional 正是单机版上
  「未启用」的真实语义。
- **单机包脚本不抄白名单**：`scripts/package-*.{sh,ps1}` 的 `bin/env.ps1` / `bin/env.sh`
  把 `conf/app.env` 的键**整体**导出给后端（空值不导出），不再逐个列举。新增一个键
  只改 `app.env` 模板，漏掉导出会让启动校验报缺项 —— 这正是要避免的第二份清单。
- **新增一个键的落点**：先问「谁按名字读它」。宿主读的 → `HostEnvironmentSchema`；功能包读的 →
  那个包的 `backend/environment.ts`（schema + `registerEnvironment` + `declare module` 三行一起改）。
  纯动态开关（没有 `env.get()` 读取点）不加 schema，直接在 `.env` / 部署环境 / 配置中心加一行。
  两种都不需要代码生成器，也不需要改配置中心。
- 写入继续复用 system-foundation 的 `/infra/config` CRUD，配置中心包不复制写协议。
- 数据库连接键只能作为下次启动配置保存；业务库连接建立前不能读取同一库里的配置中心。
