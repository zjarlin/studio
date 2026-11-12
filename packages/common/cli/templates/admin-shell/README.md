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
- 同源代理：`VITE_BASE_URL` 留空、`VITE_API_BASE=/admin-api`（省略时回落到 `app.config.json` 的相对 `apiBase`），由 Vite 原样代理到 `API_PROXY_TARGET`（默认 `http://127.0.0.1:48080`，即宿主模板默认端口）。此时浏览器只能看到 `http://localhost:5173/admin-api/**`，真实上游在服务端转发。

启动横幅会打印当前是哪种模式。后端地址可通过 `API_PROXY_TARGET` 环境变量或 `.env.local` 配置，例如：

```bash
API_PROXY_TARGET=http://127.0.0.1:48081 npm run dev
```

后端使用自定义 `API_PREFIX` 时，同时调整 `app.config.json` 的 `apiBase`；代理不会删除或改写前缀。若 `apiBase` 为绝对 URL，浏览器直接请求该地址，后端需配置跨域。`API_PROXY_TARGET` 仅用于 Vite 开发和预览，生产部署须为 `apiBase` 配置反向代理或提供可访问的后端 URL。

```bash
npm run check
npm run preview
```

`check` 依次执行类型检查、示例模型测试、ESLint、格式检查和生产构建。`dist/` 是可部署静态资源；采用 hash 路由，不要求服务器为页面路径配置回退。

## 应用配置

根目录 `app.config.json` 是应用默认值的唯一入口。`title`、`logo`、`themeColor`、页签与页脚可在右上角设置中覆盖，偏好按 `appId` 隔离保存在当前浏览器；恢复默认会重新使用根配置。

| 字段                                     | 用途                                   |
| ---------------------------------------- | -------------------------------------- |
| `formatVersion` / `template`             | 配置版本 `1` 与模板标识 `yudao`        |
| `appId`                                  | 应用标识，也是本地存储隔离依据         |
| `title` / `logo`                         | 应用名称与标志；标志同时用于 favicon   |
| `themeColor`                             | 六位十六进制主题色，如 `#409eff`       |
| `locale`                                 | 当前支持 `zh-CN`                       |
| `basePath`                               | 静态部署前缀，如 `/` 或 `/admin/`      |
| `apiBase`                                | 认证与业务 API 基址，默认 `/admin-api` |
| `showTagsView` / `showFooter` / `footer` | 页签、页脚开关与页脚文字               |
| `devtools`                                | 线上排查入口开关与可见角色，默认仅超管 |

`devtools` 对应「个性化设置 → 开发者工具 → 打开 Vue DevTools」：生产构建也能打开组件树/状态/路由/Pinia，逻辑在 Studio 的 `packages/common/devtools`（`@zjarlin/devtools`）。默认 `{ "enabled": true, "roles": ["super_admin"] }`；该入口能看到全部组件状态，不要对普通登录用户开放。生产没有 Vite 服务端，「点击组件跳转源码」不可用。

默认图标为 `public/logo.svg`。本地资源路径自动跟随 `basePath`；也支持 HTTPS 图片地址。改动部署前缀后重新构建。配置中不得写入密钥或账号；此文件会进入浏览器资源。

## 页面与功能边界

`src/pages/**/*.vue` 自动生成懒加载路由，`home.vue` 对应 `/home`，`[...path].vue` 处理 404。根路径重定向到首页。页面局部组件放在页面目录内的 `components/` 下，该目录不生成路由；可跨应用复用的组件放 `studio/packages/common/ui-kit`，不要在模板里另存一份。

`src/features/navigation/catalog.mjs` 统一声明默认菜单及路由显示元信息。页面文件决定路由，菜单管理决定侧栏的名称、排序、图标和显隐；新增页面后在菜单管理中登记对应路由。未注册的地址不会作为可点击菜单展示。页面文案通过 `src/locales/index.ts` 的 `t(key)` 读取。示例文案和数据规则集中于 `src/features/examples/`，接入真实后端时在该功能边界替换数据来源。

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

提取版本移除了原宿主的业务菜单、后端权限与账户状态、IoT 注册、外部页面包和统计脚本依赖；改为文件式路由和应用配置。首页中性图形为本模板新增的 CSS / SVG 资源。

原始 MIT 版权声明 `Copyright (c) 2021-present Archer` 和完整许可见 [LICENSE](./LICENSE)。分发或再次提取本模板时必须保留该许可。依赖包分别遵循各自许可证。

## 系统管理与基础设施

默认菜单包含用户、角色、菜单、部门、岗位、字典、登录日志、操作日志，以及参数配置、文件管理、文件配置、API 访问日志和 API 错误日志。只将页面包中的 `index.vue` 注册为路由，表单和详情作为局部组件使用。字典数据兼容原页面的跳转地址。

`app.config.json` 的 `dataMode` 默认为 `api`。显式设为 `demo` 仅用于业务页面数据演示，不模拟认证。系统页面顶部持续显示演示提示；演示数据保存在当前浏览器，重新打开页面仍保留。`src/features/system-demo/` 负责演示数据，`src/config/axios/` 是可切换的请求适配层。`dataMode: "api"` 时请求 `apiBase`，服务端失败会显示错误，不会回退演示数据。宿主须提供与这些客户端契约匹配的认证和权限后端。

页面包保持上游文件原样，排除宿主格式化与 ESLint 重写；`tsconfig.pages.json` 使用上游的 `noImplicitAny: false` 和 `strictFunctionTypes: false` 检查页面及客户端，宿主本身继续使用严格类型检查。两部分均包含在 `npm run check` 中。组件统一取自 `@ui-kit/components/*`（模板不再保留 `src/components/`）。宿主能力在 `src/compat/host.ts` 的 `installHostPorts()` 注入，上传接口在 `src/main.ts` 用 `app.provide(UPLOAD_FILE_API, FileApi)` 注入；自动导入声明在 `src/types/auto-imports.d.ts`（`useMessage`/`useI18n` 来自 `@ui-kit/host`）；系统 REST 从 `@zjarlin/system-api` 直接引入，宿主不保留 `src/api/**` 转发别名。

## 初始化登录账号

CLI 的 `--admin-username` 与 `--admin-password`（或 `--admin-password-env`）用于生成后端 Flyway 管理员初始化脚本。未指定用户名默认 `admin`，未指定密码会随机生成并在创建成功时显示一次。

脚本位于应用的 `src/main/resources/db/migration/V20260702_170699__initialize_administrator.sql`，仅写 BCrypt cost=12 摘要。它在系统用户历史种子之前向空用户表插入管理员，并建立超级管理员角色关联；初始化后通过系统用户库认证。脚本不更新已有用户，不把明文密码或摘要放进前端资源。

前端登录、权限、个人资料、退出和改密使用现有 `/system/auth/*`、`/system/user/profile/*` API。首次访问与退出后显示标准账号密码表单，后台未连接时显示请求错误。设置 `apiBase` 指向真实后台或配置反向代理；不存在独立预览认证服务。

页面通过显式依赖包的 `/pages` 与 `v-meta:id` 装配，不复制源码、不生成菜单 SQL。菜单管理中的元数据优先，源码提供锚点与默认值。
