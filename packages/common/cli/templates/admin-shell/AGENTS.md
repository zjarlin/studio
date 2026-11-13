# 管理后台模板维护约定

## 职责与真实入口

- 本目录是 CLI 复制的 Vue 应用模板，不是独立平台工作台。应用壳、路由、偏好和示例可以在新目录中独立安装构建。
- 配置分两段：**构建期**只有 `ui/.env` 的 `VITE_*`（`VITE_APP_ID` / `VITE_BASE_PATH` / `VITE_API_BASE` / `VITE_DATA_MODE` / 兜底 `VITE_APP_TITLE`），**运行期**（标题、logo、主题色、locale、页签/页脚、登录页、DevTools 门控）由后端 `GET <apiBase>/system/app-config` 下发。应用使用 `src/config.ts` 的 `appConfig`、`settings`、`resetSettings`、`resolveAssetUrl` 与 `initializeConfigurationCenter`。禁止将公司、账号、地址或部署目录写入源码。
- `src/main.ts` 装配 Vue、Element Plus 和路由。依赖版本以 `package.json` 与 `package-lock.json` 为准，不引用外部仓库 `node_modules` 或宿主私有页面。
- `@ui-kit/layout` 负责布局与设置；`src/pages/` 只保留宿主页面；`src/features/examples/` 保留教学模型、持久化和文案。共享账号、导航、请求、组件注册与类型不复制进模板。

## 最小消费示例

```ts
import { appConfig, settings, resetSettings } from '@/config'

settings.title = appConfig.title
settings.dark = true
resetSettings()
```

页面的用户可见文案使用 `import { t } from '@/locales'`；功能文案必须在功能边界声明并由 `src/locales/index.ts` 装配。局部 UI 放在页面目录的 `components/` 下以避免生成路由。

## 配置、生命周期与错误

- `VITE_APP_ID` 不得在初始化后随意改变，否则用户将进入新的浏览器存储空间。仓库里不再有 `app.config.json`：运行期配置的默认值写在应用模块的 `db/migration/V20261112_200000__runtime_configuration_seed.sql`（`infra_config`，`category='ui'`），改它就是改「默认品牌」，改完等一个缓存窗口（默认 60 秒）生效，不必重新发版。
- 业务页面由依赖包与稳定锚点声明并懒加载，生效菜单配置决定路径；登录、个人中心和 404 是壳的固定入口。
- UI 偏好通过 Vue 响应式对象自动持久化，恢复默认只覆盖本应用的偏好。存储失败明确记录到控制台并保留当前内存状态。
- 主题变量作用于 document 根节点，让 body 中的弹窗、抽屉、下拉框、加载遮罩与空态继承深色模式。禁止向具体业务页面散落全局白底补丁。
- 线上排查入口（Vue DevTools）由 `packages/common/devtools` 提供，模板只负责三处接线：`vite.config.ts` 的 `vue({features:{prodDevtools:true}})` + `studioDevTools()`、`src/main.ts` 在 `createApp()` 之前 `await initializeConfigurationCenter()` + `await installDevTools()`、运行期配置 `devtools` 段门控（默认仅 `super_admin`）。不得在本模板另复制客户端或手写 hook。
- 本地示例数据不代表服务端认证或持久化。真实业务的鉴权、API 错误与数据生命周期由宿主负责。
- **管理 API 默认让浏览器直连后端**：`VITE_API_BASE` 写绝对地址（`VITE_BASE_URL` + `/admin-api`），它是唯一的地址来源（`src/config.ts` 与 `vite.config.ts` 都走 `readBuildConfiguration`）。理由：同源代理下浏览器 Network / DevTools 的「请求网址」只有 `http://localhost:5173/admin-api/**`，真实上游在 Node 进程里，排查时会被误当成后端地址。
- 确需代理时（后端仅本机可达 / 不允许跨域），`VITE_BASE_URL` 留空、`VITE_API_BASE` 用相对前缀，Vite 会原样转发到 `API_PROXY_TARGET`（默认 `http://127.0.0.1:48080`）；`vite.config.ts` 的 `apiBaseBanner` 会把两种模式都打印出来，只代理根相对前缀。后端 `API_PREFIX` 与前端 `apiBase` 必须一致，代理不改写前缀。生产静态部署由宿主配置反向代理。
- 配置实现复用 `@ui-kit/config/application` 的 `createShellConfiguration(readBuildConfiguration(import.meta.env))`；模板只保留环境适配，不复制配置中心、偏好持久化或主题投影实现。
- 已有表的 CRUD 优先登记运行期元数据；编译期生成链已退役，不恢复生成器。
- 壳消费 `@ui-kit/layout` 与 `@ui-kit/compat`，登录页走 `@zjarlin/feature-login`。`main.ts` 注入配置、认证、字典、图标和登录组件端口；`router.ts` 调 `configureHostRouter`。完整生成宿主的构建与浏览器证据仍是交付前提。

## 验证与验收

在本目录运行：

```bash
npm ci
npm run check
npm run dev
```

首次无锁文件时先运行 `npm install` 并提交锁文件。修改 CLI 模板后还要由 CLI 生成到临时目录，在生成结果中重新安装、检查与构建，防止模板外文件依赖泄漏。

真实浏览器检查：首页、CRUD、左树右表、404、菜单折叠、关闭活动页签、设置即时生效与刷新后持久化；深色模式下打开弹窗、抽屉与下拉框，检查加载/空态/禁用态；在手机宽度检查菜单遮罩与内容可读性。没有真实浏览器证据不得宣称交互通过。

保留 `LICENSE` 与 README 来源说明，修改提取边界时同步更新。不要恢复原宿主的业务品牌、后端菜单依赖或隐式统计脚本。

## 页面权限门（强制）

`v-hasPermi` / `v-hasRole` 已弃用：运行期指令只能 `display: none`，子组件已经 setup/mounted，
`onMounted` 里的接口照常调用。**要「不显示也不请求」只能靠不创建组件。**

- 新代码写 `<Auth permi="system:user:create">…</Auth>`（角色用 `role`，多个值任一命中，`permi` 与 `role` 同时写要都满足），
  或 `v-if="$hasPermi(['system:user:create'])"`。脚本里用 `import { usePermission } from '@ui-kit/host'` 的 `hasPermi/hasRole`。
- 存量 `v-hasPermi` 由 `vite.config.ts` 的 `demotePermissionDirectives()` 在**编译期**改写成 `v-if`，
  条件为假时组件不会被创建。不要在模板里重新手写 `v-if` + 指令的组合，也不要把指令当成能阻断请求的手段。
- 两个全局判定方法 `$hasPermi` / `$hasRole` 在 `src/main.ts` 注入（来自 `@/utils/permission`），
  `<Auth>` 与 `usePermission()` 读 `@ui-kit/host` 的权限端口，在 `@ui-kit/compat` 注入一次。
- 服务端授权不因前端隐藏而放宽：隐藏只是体验层，接口必须自行鉴权。

## 公共系统页面接入

- `package.json.dependencies` 显式安装页面包，`/pages` 与 `v-meta:id` 是唯一业务入口来源，不复制页面。
- 宿主不生成 `src/api/**`：`@zjarlin/system-api` 由直接依赖引入，宿主源码与页面包都直接 import 它；不生成菜单 SQL，也不允许手写第二份实现。
- 包只消费 `@ui-kit/host` / `@ui-kit/http` / `@ui-kit/components`；`@/` 只给宿主自身源码用，包内出现 `@/` 即缺陷。
- 宿主能力在 `main.ts` 调 `@ui-kit/compat/host` 的 `installHostPorts(bindings)` 注入（`createApp()` 之前），上传接口用 `app.provide(UPLOAD_FILE_API, FileApi)`；auto-import 的 `useMessage`/`useI18n` 来自 `@ui-kit/host`。
- 组件与工具一律取 `@ui-kit/*`（含 `NavigationMenu`），模板不保留 `src/components/` 副本。
- `router.ts` 用后端生效路径装配已安装页面，UI 元数据优先；代码是稳定锚点与默认值。
- 演示模式从同一编译契约初始化菜单，不维护静态菜单表或旧目录升级器。
- 个人中心直接导入用户包并通过 props 传入状态；认证、后端授权和会话刷新保持原边界。

## 模板静态门禁

仓库根运行 `node studio/scripts/feature-package-check/template.mjs`：调用真实 frontendFiles，分别生成 flat/legacy 内存文件，检查路径、依赖、路由端口、初始化顺序与例子保留。TypeScript 路径必须从生成宿主的 node_modules 解析；生成器只重写 Vite 源码与 dependencies 的 Studio 相对路径，不重写 tsconfig。
