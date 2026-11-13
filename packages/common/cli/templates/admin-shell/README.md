# 应用管理后台

Vue 3 与 Element Plus 管理后台。经典暗侧栏、工具条、面包屑、多页签、响应式布局和个性化设置开箱即用。登录、权限和个人资料使用已有后端；业务示例可使用当前浏览器中的演示数据。

## 开发与验证

需要 Node.js 22.12 或更新版本。在本目录执行：

```bash
npm ci
npm run dev
```

首次从模板开发且尚无锁文件时使用 `npm install`，随后提交生成的 `package-lock.json`。访问终端打印的本机地址。

先启动应用后端。管理 API 有两种接法，**默认直连**，因为同源代理会让浏览器的「请求网址」只显示 dev server：

- 直连（推荐）：在 `.env` 写 `VITE_BASE_URL=http://127.0.0.1:48080` + `VITE_API_BASE=${VITE_BASE_URL}/admin-api`，浏览器直接请求后端，Network / DevTools 里看到的是真实地址；后端需允许该来源（CORS）。
- 同源代理：`VITE_BASE_URL` 留空、`VITE_API_BASE=/admin-api`，由 Vite 原样代理到 `API_PROXY_TARGET`（默认 `http://127.0.0.1:48080`，即宿主模板默认端口）。此时浏览器只能看到 `http://localhost:5173/admin-api/**`，真实上游在服务端转发。

启动横幅会打印当前是哪种模式。后端地址可通过 `API_PROXY_TARGET` 环境变量或 `.env.local` 配置，例如：

```bash
API_PROXY_TARGET=http://127.0.0.1:48081 npm run dev
```

后端使用自定义 `API_PREFIX` 时，同时调整 `.env` 的 `VITE_API_BASE`；代理不会删除或改写前缀。若 `apiBase` 为绝对 URL，浏览器直接请求该地址，后端需配置跨域。`API_PROXY_TARGET` 仅用于 Vite 开发和预览，生产部署须为 `apiBase` 配置反向代理或提供可访问的后端 URL。

```bash
npm run check
npm run preview
```

`check` 依次执行类型检查、示例模型测试、ESLint、格式检查和生产构建。`dist/` 是可部署静态资源；采用 hash 路由，不要求服务器为页面路径配置回退。

## 应用配置

配置按「改它要不要重新构建」拆成两半，中间没有第三类字段：

| 放哪                                   | 字段                                                                                                 | 怎么改                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `ui/.env` 的 `VITE_*`                  | `VITE_APP_ID`、`VITE_BASE_PATH`、`VITE_API_BASE`、`VITE_DATA_MODE`、`VITE_APP_TITLE`                 | 改完重新构建                               |
| 后端 `infra_config`（`category='ui'`） | `title`、`logo`、`themeColor`、`locale`、`showTagsView`、`showFooter`、`footer`、`login`、`devtools` | 改完等一个缓存窗口（默认 60 秒），无需发版 |

判据只有一句：**浏览器发出任何请求之前是否必须已知，或者是否决定产物结构**。`appId` 是 localStorage
命名空间、`basePath` 写进资源 URL、`apiBase` 决定请求去哪、`dataMode` 是部署事实 —— 这些只能是构建期常量；
标题、logo、主题色、登录页布局、页脚、DevTools 门控都是运营内容，固化进产物就等于「改一句文案要发一次版」。

- **前端**：`@zjarlin/config-center`（Studio 的 `packages/common/config-center`）。`src/config.ts` 在模块求值时读一次
  `VITE_*`（`auth.ts` / `config/axios` 在 import 阶段就要用），随后 `main.ts` 在 `createApp()`/`mount()`
  之前 `await initializeConfigurationCenter()` 拉 `GET <apiBase>/system/app-config` 并就地填进 `appConfig`。
- **后端**：`impl-config-center-ktor` 提供匿名只读端点（裸 JSON，不套 `{code,data,msg}`），默认缓存 60 秒
  （`app.runtimeConfig.cacheSeconds`），路径可用 `app.runtimeConfig.path` 覆盖。
- **种子数据**：`<应用模块>/src/main/resources/db/migration/V20261112_200000__runtime_configuration_seed.sql`
  （PostgreSQL）与 `.../migration-sqlite/V20261112_200000__runtime_configuration_seed.sql`（SQLite），
  `ON CONFLICT DO NOTHING`，不会覆盖已有的人工修改；CLI 按 `--app-title` / `--theme-color` / `--login-*` 等参数生成。
- **值的编码**：`true` / `false` / `null` 是字面量，以 `{` 或 `[` 开头按 JSON 解析，其余原样当字符串 ——
  所以标题不会被误解析成数字，而 `login` / `devtools` 要写成 JSON 字符串。
- **白名单**：`src/config.ts` 的 `runtimeDefaults()` 的键集合决定后端能改哪些字段；漏写的键后端下发了也不生效。
- 用户偏好仍在浏览器里按 `appId` 隔离保存，恢复默认回到「后端下发值」（拿不到时回到构建期默认值）。

`devtools` 对应「个性化设置 → 开发者工具 → 打开 Vue DevTools」：生产构建也能打开组件树/状态/路由/Pinia，逻辑在 Studio 的 `packages/common/devtools`（`@zjarlin/devtools`）。默认 `{ "enabled": true, "roles": ["super_admin"] }`；该入口能看到全部组件状态，不要对普通登录用户开放。生产没有 Vite 服务端，「点击组件跳转源码」不可用。

默认图标为 `public/logo.svg`。本地资源路径自动跟随 `basePath`；也支持 HTTPS 图片地址。改动部署前缀后重新构建。`.env` 只放构建期身份与地址，不得写入密钥或账号 —— 它会进入浏览器资源。

配置接口不可用不是致命错误：超时后回落内置默认值，`console.warn` 记一条，页面照常渲染。

## 页面与功能边界

`src/pages/**/*.vue` 自动生成懒加载路由，`home.vue` 对应 `/home`，`[...path].vue` 处理 404。根路径重定向到首页。页面局部组件放在页面目录内的 `components/` 下，该目录不生成路由；可跨应用复用的组件放 `studio/packages/common/ui-kit`，不要在模板里另存一份。

`src/features/navigation/catalog.mjs` 统一声明默认菜单及路由显示元信息。页面文件决定路由，视图管理决定每个视图（目录 / 页面 / 按钮）的名称、排序、图标与侧栏显隐；新增页面后在视图管理中登记对应路由。未注册的地址不会作为可点击菜单展示。页面文案通过 `src/locales/index.ts` 的 `t(key)` 读取。示例文案和数据规则集中于 `src/features/examples/`，接入真实后端时在该功能边界替换数据来源。

右上角用户菜单提供个人中心和退出系统。个人中心支持头像预览选择、昵称、邮箱、手机与性别修改。首次访问和退出后都显示账号密码登录页；刷新和直接访问旧地址仍须登录。退出会清除会话、个人信息与已打开页签，保留界面偏好和演示业务数据。登录与密码修改沿用现有 Yudao 后端接口，浏览器不保存密码。

登录与个人资料在所有数据模式下都使用 `/system/auth/login`、`logout`、`get-permission-info` 及 `/system/user/profile/*` 的真实接口，失效会话返回登录页。API 模式侧栏使用服务端权限菜单，接口失败不会回退到演示数据。模板提供前端会话流程，不包含认证服务端；服务端仍须验证权限。

维护和消费约定见 [AGENTS.md](./AGENTS.md)。

## 来源与许可

布局提取自本仓库现有 Yudao Vue 管理后台，保留经典布局的侧栏 / Logo / 工具条 / 多页签 / 内容结构及语义主题变量。来源文件相对于 Studio 仓库：

- `<宿主>/ui/src/layout/components/useRenderLayout.tsx` 的 `renderClassic`
- `<宿主>/ui/src/layout/components/Logo/src/Logo.vue`
- `<宿主>/ui/src/layout/components/Setting/src/Setting.vue`
- `<宿主>/ui/src/styles/var.css`
- `<宿主>/ui/LICENSE`

提取版本移除了原宿主的业务菜单、后端权限与账户状态、IoT 注册、外部页面包和统计脚本依赖；改为文件式路由与「构建期变量 + 后端运行期配置」两段式配置。首页中性图形为本模板新增的 CSS / SVG 资源。

原始 MIT 版权声明 `Copyright (c) 2021-present Archer` 和完整许可见 [LICENSE](./LICENSE)。分发或再次提取本模板时必须保留该许可。依赖包分别遵循各自许可证。

## 系统管理与基础设施

默认菜单包含用户、角色、菜单、部门、岗位、字典、登录日志、操作日志，以及参数配置、文件管理、文件配置、API 访问日志和 API 错误日志。只将页面包中的 `index.vue` 注册为路由，表单和详情作为局部组件使用。字典数据兼容原页面的跳转地址。

`VITE_DATA_MODE` 默认为 `api`。显式设为 `demo` 仅用于业务页面数据演示，不模拟认证。系统页面顶部持续显示演示提示；演示数据保存在当前浏览器，重新打开页面仍保留。`src/features/system-demo/` 负责演示数据，`src/config/axios/` 是可切换的请求适配层。`VITE_DATA_MODE=api` 时请求 `VITE_API_BASE`，服务端失败会显示错误，不会回退演示数据。宿主须提供与这些客户端契约匹配的认证和权限后端。

页面包保持上游文件原样，排除宿主格式化与 ESLint 重写；`tsconfig.pages.json` 使用上游的 `noImplicitAny: false` 和 `strictFunctionTypes: false` 检查页面及客户端，宿主本身继续使用严格类型检查。两部分均包含在 `npm run check` 中。组件统一取自 `@ui-kit/components/*`（模板不再保留 `src/components/`）。宿主能力在 `src/compat/host.ts` 的 `installHostPorts()` 注入，上传接口在 `src/main.ts` 用 `app.provide(UPLOAD_FILE_API, FileApi)` 注入；自动导入声明在 `src/types/auto-imports.d.ts`（`useMessage`/`useI18n` 来自 `@ui-kit/host`）；系统 REST 从 `@zjarlin/system-api` 直接引入，宿主不保留 `src/api/**` 转发别名。

## 初始化登录账号

CLI 的 `--admin-username` 与 `--admin-password`（或 `--admin-password-env`）用于生成后端 Flyway 管理员初始化脚本。未指定用户名默认 `admin`，未指定密码会随机生成并在创建成功时显示一次。

脚本位于应用的 `src/main/resources/db/migration/V20260702_170699__initialize_administrator.sql`，仅写 BCrypt cost=12 摘要。它在系统用户历史种子之前向空用户表插入管理员，并建立超级管理员角色关联；初始化后通过系统用户库认证。脚本不更新已有用户，不把明文密码或摘要放进前端资源。

前端登录、权限、个人资料、退出和改密使用现有 `/system/auth/*`、`/system/user/profile/*` API。首次访问与退出后显示标准账号密码表单，后台未连接时显示请求错误。把 `VITE_API_BASE` 指向真实后台或配置反向代理；不存在独立预览认证服务。

页面通过显式依赖包的 `/pages` 与 `v-meta:id` 装配，不复制源码、不生成菜单 SQL。视图管理中的元数据优先，源码提供锚点与默认值。

## 共享壳边界

布局、账号会话、请求传输、导航与全局组件注册直接消费 `@zjarlin/ui-kit`，登录页消费 `@zjarlin/feature-login`。`src/locales/index.ts` 仅桥接模板教学词条，壳词条来自共享包；`src/features/examples` 与两个 examples 页面有意仅模板保留。主入口在配置请求之前注入宿主端口，路由模块注入共享 router 端口。构建期配置与默认后端端口仍由本宿主管理。
