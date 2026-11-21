# Config Center（前端）

运行期应用配置中心：宿主用构建覆盖与 `public/runtime-config.js` 确定启动身份和跨域配置接口，
其余所有「发版之后还想改」的内容（标题、logo、主题色、语言、页签/页脚、登录页展示、DevTools 门控）
都在 `mount()` 之前从后端取一次。

仓库内通过 `@zjarlin/config-center` 消费；未发布为独立 npm 制品。包内同时提供自治的
Cordis 配置插件，源码直出，不产出 `dist/`。

## 是什么 / 解决什么问题

它做三件事：**解析构建期变量**、**按超时拉一次后端配置**、**把结果按白名单收敛成稳定形状**。

它**不做**：不 import `vue` / `element-plus` / 任何宿主代码（响应式由宿主自己决定）、
不判断「谁能看」（角色门控在宿主）、不写 localStorage、不发第二次请求。

**不要**在宿主里另写一份 `fetch('/system/app-config')` 或再实现一遍字段校验：白名单不一致时
会出现「后端改了 logo，这个主题生效那个主题不生效」这类无法复现的问题。

## 启动配置文件

宿主可以在静态产物旁放置一个 `public/runtime-config.js`，由它写入公开的
启动参数，由宿主作为 `readBuildConfiguration(env, bootstrap)` 的第二个参数传入。部署时只替换这个文件，就能切换跨域后端地址，
不需要重新构建，也不需要给数据库增加首批 `ui` 配置行。它只允许放公开启动值，数据库连接、JWT
等私密配置仍留在后端；后端 `infra_config` 的 `category='ui'` 只是可选的运行期覆盖。

判据是「浏览器发出任何请求之前是否必须已知，或者是否决定产物结构」。新增字段时先问这句；
答「否」就必须走后端，否则等于把运营改动变回发版改动。

| 进 `VITE_*`（构建期） | 走后端（运行期） |
| --- | --- |
| `appId`、`basePath`、`dataMode` 等构建覆盖；公开启动默认值来自宿主的 `public/runtime-config.js` | 业务 `apiBase`、标题、logo、主题色、locale、页签/页脚、`login`、`devtools` |

## 公开导出

裸入口 `@zjarlin/config-center`（`frontend/index.ts`）实际导出：

| 导出 | 说明 |
| --- | --- |
| `createConfigurationCenter(options)` | 创建实例，返回 `RuntimeConfigurationState` |
| `readBuildConfiguration(import.meta.env)` | 合并构建覆盖与宿主 `runtime-config.js` 的公开启动默认值；缺 API 地址时使用同源 `/admin-api` 引导 |
| `withRuntimeDefaults(overrides?)` | 在 `DEFAULT_RUNTIME_CONFIGURATION` 上补宿主自己的段（如 `login`） |
| `resolveRuntimeConfigUrl(apiBase, path)` | 拼接配置端点地址，兼容根相对与绝对 `apiBase` |
| `normalizeBasePath` / `normalizePath` | 部署前缀归一化 |
| `normalizeRuntimeConfiguration` / `normalizeThemeColor` / `normalizeDevToolsConfiguration` | 通用白名单归一化器 |
| `DEFAULT_LOGIN_CONFIGURATION` / `normalizeLoginConfiguration` / `validateLoginConfiguration` / `LoginConfiguration` | 登录页配置契约；`login` 归一化器已内置 |
| `DEFAULT_RUNTIME_CONFIGURATION` | 内置默认值（冻结对象） |
| `fetchRuntimeConfiguration` / `readEnvelope` / `DEFAULT_TIMEOUT_MS` | 传输层与包络解包 |
| `RuntimeConfigurationState` / `RuntimeConfigurationOptions` / `ConfigurationNormalizer` / `BuildConfiguration` / `RuntimeBootstrapConfiguration` | 类型 |

子路径 `@zjarlin/config-center/frontend/*` 可用，例如 `frontend/env.ts` 供 `vite.config.ts` 复用同一套解析。

### 自治插件入口

`@zjarlin/config-center/di` 是配置中心的唯一 Cordis 装配入口。它通过
`@Single(CompiletimePlugin)` 注册 `ConfigurationCenterCompiletimePlugin`，由宿主的
`getAll(CompiletimePlugin)` 统一执行。宿主只通过
`@Single(CONFIGURATION_CENTER_INPUT)` 提供引导参数与平台适配。需要跨设备保存时，功能包在自己的
`./di` 入口用 `@Single(SettingsPersistencePort)` 提供实现；没有实现只使用本地缓存，注册多个则报错。
`./application` 拥有偏好归一化、`CustomConfig` 注册和按身份串行保存的实现。插件负责：

- 提供 `host:configuration`；
- 在 Vue 应用创建前初始化配置；
- 监听登录、退出和租户切换后的会话修订；
- 当前 Cordis Fiber 卸载时注销配置贡献并释放配置实现。

这条边界不扫描源码目录，也不允许宿主恢复 `HostConfigurationRuntime`、`root.plugin(...)`
或逐服务手工注册。共享接口和 token 位于 `@zjarlin/config-center/shared`。

## 用法

```ts
import { createConfigurationCenter, readBuildConfiguration } from '@zjarlin/config-center'

const build = readBuildConfiguration(import.meta.env)
const center = createConfigurationCenter({ build, defaults: { title: build.title, themeColor: '#409eff' } })
await center.load()          // 必须在 createApp()/mount() 之前
Object.assign(appConfig, center.value)
```

**`center.load()` 必须在 `mount()` 之前 `await`**：首屏的品牌、主题、登录页展示都依赖它，
挂载后再补会让页面先闪一版默认值。

不自动请求是刻意的：自动请求会让人误以为「读到的时候一定是远端值」，而实际拿到的是默认值。

`defaults` 的键集合就是**白名单** —— 漏写的键后端下发了也不生效，这是有意的，
避免后端多塞字段改变前端行为。`login` 的嵌套归一化器已经内置，宿主只需要提供默认值：

```ts
const center = createConfigurationCenter({
  build,
  defaults: withRuntimeDefaults({ login: DEFAULT_LOGIN_CONFIGURATION }),
})
```

其它宿主自定义嵌套段仍通过 `normalizers` 显式注册。

## 契约与失败语义

- 端点：`GET <apiBase><runtimeConfigPath>`，默认 `/system/app-config`，匿名可访问。
  `path` / `url` / `timeoutMs` / `fetcher` 可覆盖，便于测试或同源静态 JSON。
- 响应：**裸 JSON 对象**（也接受平台统一包络 `{ code, data, msg }`，取 `data`）。
  **包络必须按 `code === 0` 判定**，不能只看「有没有 `data` 键」：这块平台的鉴权失败与未知路由
  也回 HTTP 200 + `{"code":401,"data":null}`，只看 `data` 会把「端点没部署」误报成「远端配置已加载」。
- 键集合：由宿主传入的 `defaults` 决定（见上）。
- 类型不符（`showTagsView: "false"`）一律落回默认值，绝不让脏配置把整页搞崩。
- 主题色只认六位十六进制；`devtools` 段整体校验，写坏一段就整段回落 —— 生产 DevTools 能看到全部组件状态，
  宁可关掉也不要用半份脏配置决定谁能打开它。
- 失败语义：超时（`DEFAULT_TIMEOUT_MS`，默认 4000 ms）、非 2xx、响应体不是对象、包络 `code !== 0`
  → `source === 'fallback'`，`value` 全部是默认值，**`load()` 不抛异常**。宿主只负责 `console.warn`。

## 与宿主的关系 / 边界

| 文件 | 职责 |
| --- | --- |
| `frontend/index.ts` | 公共入口：组装、归一化、状态机 |
| `frontend/env.ts` | 构建期解析（`vite.config.ts` 也复用它） |
| `frontend/client.mjs` | 传输：一次带超时的 GET，失败不抛；包络按 `code === 0` 判成功 |
| `frontend/normalize.mjs` | 归一化白名单 |
| [`AGENTS.md`](./AGENTS.md) | Agent 使用与验证边界 |

`RuntimeConfigurationState` 的 `source` 只有 `remote` / `fallback` 两种；`error` 仅用于 console 诊断，
**不要展示给用户**。`loaded` 表示「是否成功拿到过远端配置」。

## 验证

```bash
node --test studio/packages/common/config-center/frontend/config-center.test.mjs
```

在仓库根执行；不依赖 `node_modules`。覆盖构建期缺失变量报错、前缀归一化、地址拼接、
白名单丢弃脏字段、归一化器保住嵌套默认值、超时/非 2xx/包络 `code !== 0` 均落回 fallback 且不抛。

宿主侧再跑 `cd ui && npm run typecheck` 确认类型消费正确。
