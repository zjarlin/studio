# 管理后台模板维护约定

## 职责与真实入口

- 本目录是 CLI 复制的 Vue 应用模板，不是独立平台工作台。应用壳、路由、偏好和示例可以在新目录中独立安装构建。
- 默认配置只来自根 `app.config.json`；应用使用 `src/config.ts` 的 `appConfig`、`settings`、`resetSettings` 与 `resolveAssetUrl`。禁止将公司、账号、地址或部署目录写入源码。
- `src/main.ts` 装配 Vue、Element Plus 和路由。依赖版本以 `package.json` 与 `package-lock.json` 为准，不引用外部仓库 `node_modules` 或宿主私有页面。
- `src/layout/` 负责布局与设置；`src/pages/` 负责路由页面；`src/features/examples/` 负责示例模型、持久化和文案。

## 最小消费示例

```ts
import { appConfig, settings, resetSettings } from '@/config'

settings.title = appConfig.title
settings.dark = true
resetSettings()
```

页面的用户可见文案使用 `import { t } from '@/locales'`；功能文案必须在功能边界声明并由 `src/locales/index.ts` 装配。局部 UI 放在页面目录的 `components/` 下以避免生成路由。

## 配置、生命周期与错误

- `app.config.json` 必须保留版本和模板标识；`appId` 不得在初始化后随意改变，否则用户将进入新的浏览器存储空间。
- 业务页面由依赖包与稳定锚点声明并懒加载，生效菜单配置决定路径；登录、个人中心和 404 是壳的固定入口。
- UI 偏好通过 Vue 响应式对象自动持久化，恢复默认只覆盖本应用的偏好。存储失败明确记录到控制台并保留当前内存状态。
- 主题变量作用于 document 根节点，让 body 中的弹窗、抽屉、下拉框、加载遮罩与空态继承深色模式。禁止向具体业务页面散落全局白底补丁。
- 线上排查入口（Vue DevTools）由 `packages/common/devtools` 提供，模板只负责三处接线：`vite.config.ts` 的 `vue({features:{prodDevtools:true}})` + `studioDevTools()`、`src/main.ts` 在 `createApp()` 之前 `await installDevTools()`、`app.config.json` 的 `devtools` 门控（默认仅 `super_admin`）。不得在本模板另复制客户端或手写 hook。
- 本地示例数据不代表服务端认证或持久化。真实业务的鉴权、API 错误与数据生命周期由宿主负责。
- Vite 开发与预览将相对 `apiBase` 原样代理到应用宿主默认 `http://127.0.0.1:48080`，可用 `API_PROXY_TARGET` 调整；后端 `API_PREFIX` 与前端 `apiBase` 必须一致。生产静态部署由宿主配置反向代理。
- 新功能优先从元数据与已有生成链路产出；不得手工修改可重复生成的业务页面来掩盖生成器缺陷。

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

## 公共系统页面接入

- `package.json.dependencies` 显式安装页面包，`/pages` 与 `v-meta:id` 是唯一业务入口来源，不复制页面。
- CLI 的 `frontend-api.js` 只同步 API 适配契约及 `src/api/provenance.json`，不生成菜单 SQL。
- `router.ts` 用后端生效路径装配已安装页面，UI 元数据优先；代码是稳定锚点与默认值。
- 演示模式从同一编译契约初始化菜单，不维护静态菜单表或旧目录升级器。
- 个人中心直接导入用户包并通过 props 传入状态；认证、后端授权和会话刷新保持原边界。
