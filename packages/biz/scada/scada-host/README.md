# 宿主端口、请求客户端与取数适配功能包（@zjarlin/scada-host）

组态模块与「宿主应用」之间那条**窄接口**：容器里的平台请求客户端（Eden 策略层）与登录身份、按租户资产库拼出来的
`/iot/scada-asset/*` 端点、画面存储适配器与工作台能力声明、发布页 API、以及全模块共用的中文词条。
包里没有一个 `.vue`，装它不会带来任何界面；它解决的是「同一套画布代码怎么在 JVM 宿主、浏览器资产网关和
Electron/Tauri 桌面端上跑起来」，所以必须比 `scada-kernel` 更靠近宿主，又要和界面彻底分开。

它单独成包，是因为 `scada-editor` / `scada-symbols` / `scada-3d` / `scada-runtime` / `scada-ui` 全都需要
「一个平台请求客户端 + 一个 identity」，而如果用相对路径互相引，任何一处改 URL 都要全仓改。现在只有这一个地方拼端点。

## 目录

| 目录 | 职责 |
| --- | --- |
| `frontend/api/http.ts` | **身份/存储注入点**：`configureCanvasModule({ identity, identityRevision, apiBase })`、`canvasApiBase()`；HTTP 由容器注入 `EDEN_CLIENT` |
| `frontend/api/scadaApi.ts` | `ScadaHostApiService`（`@Single`，`@inject(EDEN_CLIENT)`）：租户资产端点 `/iot/scada-asset/{resource,delete-resource,restore-resource,archived,changes,symbols,...}` |
| `frontend/api/di.ts` | 三个 HTTP 服务的 DI 登记入口；宿主与验收夹具 import 它，`@Single` provider 才进容器 |
| `frontend/api/http.ts` 的 `fetchOpenApiDocument()` | 后端实时 OpenAPI 文档（走 `HOST_NETWORK_FETCH` 物理跳，**不走**平台请求客户端） |
| `frontend/host/identity.ts` | 登录身份（租户/用户/令牌）与登录版本号 `canvasIdentityRevision()`，宿主切换租户后重建会话 |
| `frontend/host/i18n.ts` | `useI18n()`：所有文案走宿主的 vue-i18n 全局实例，包内不自带第二套 locale |
| `frontend/host/source-route.ts` | 源码定位（元素拾取/资产定位）的宿主路由快照与安装器 |
| `frontend/workspace/view-store.ts` | 画面存储协议：`CanvasViewStore`、`ScadaView`、`ScadaProjectState` 等类型 + 注入/读取 |
| `frontend/workspace/desktop.ts` | 桌面/资产网关会话：`scadaClient`、`desktopState`、身份版本变化时重建 |
| `frontend/workspace/asset-client.ts` | `createAssetViewStore(request)`：把资产接口包成画布要的存储，浏览器宿主用 |
| `frontend/workspace/action-host.ts` | 画布动作槽 `DRAWING_ACTION_HOST`：编辑器把 CAD / 3D / 合成保存 Teleport 到工作台顶栏，无槽时退回原位 |
| `frontend/workspace/capabilities.ts` | `CanvasWorkspaceCapabilities` + `configureCanvasWorkspace()`：哪些工具/工程包/回收站/图元库真的可用 |
| `frontend/workspace/contracts.ts` | 工作台 URL 与能力共用类型（`WorkspaceTool`、`WorkshopTab`、`EditorMode`） |
| `frontend/workspace/form-submit.ts` | 表单图元提交：`formSubmitPayload()` 组载荷、`dispatchFormSubmit()` 交给宿主 |
| `frontend/workspace/scada-asset-cache.ts` | 资产缓存与 `loadScadaAssets(request, force?)`（并发去重、强制刷新） |
| `frontend/workspace/screen-content.mjs` | 画面内容字节上限与内容规范化（纯函数，有测试） |
| `frontend/published-pages/api.ts` | `ScadaPublishedPageService`：`readPage` / `pageHistory` / `resolvePage` / `publishPage` / `rollbackPage` |
| `frontend/project-assets/api-polling.ts` | `ScadaProjectApiService`：接口资产取数与动作、轮询、超时、`/iot/scada-asset/apis/{code}`、`actions` |
| `frontend/project-assets/api-logic.ts` | 接口调用逻辑的编译与执行包装（与 `online-openapi` 同规则） |
| `frontend/i18n/messages.ts` | 全模块共用的中文词条包，宿主 `main.ts` 合并进自己的 messages |

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 场景/资产类型与脚本求值 |
| `@zjarlin/canvas-kernel` | `peerDependencies` | HTML 接口桥的字节上限等常量 |
| `@zjarlin/online-openapi-ui` | `peerDependencies` | 接口资产的取数与变量校验规则只在这里有一份 |
| `@zjarlin/http` | `peerDependencies` | 平台请求层（Eden 策略层）；画布只消费 `EDEN_CLIENT` 契约，不另立 HTTP 端口 |
| `@zjarlin/cordis-ext` | `peerDependencies` | `getServiceOptional` 解析容器里的请求客户端与其它宿主端口 |
| `vue` `vue-i18n` `vue-router` | `peerDependencies` | `Ref`、词条、路由快照 |
| `typescript` | `peerDependencies: 6.0.3`（精确版本） | 接口逻辑编译所用编译器 API 版本；精确钉住才与 `bunfig.toml` 的 `exact = true` 及根 `bun.lock` 一致，写范围会让清单与实际解析悄悄分叉 |

方向：**只能依赖 `scada-kernel` 与公共包，不能依赖任何 `@scada-*` 功能包**。当前 `scada-host` 源码里只有
`@scada-kernel` 一个组态别名（9 处），没有 `@scada-editor` / `@scada-runtime` 之类的反向引用。

## 边界

- 不画界面、不做布局：本包没有 `.vue`。需要一个面板就去对应功能包。
- 不猜后端契约：端点前缀集中在 `scadaApi.ts` / `published-pages/api.ts` / `project-assets/*`，
  其他地方一律通过 `useService(ScadaHostApiService / ScadaPublishedPageService / ScadaProjectApiService)` 注入，不在组件里拼 URL，也不再使用模块级请求门面。
- 不持有登录状态：`identity.ts` 只是「宿主给的函数 + 版本号 Ref」，登录、租户切换、令牌刷新都在宿主。
- 不实现画布存储：`view-store.ts` 只有协议与注入点；具体实现由宿主（IPC/HTTP）或 `createAssetViewStore(request)` 提供。
- 不做图片/文件上传：那属于宿主 HTTP 能力；包内只消费 `@zjarlin/http` 的 `RequestClient`，不另定一套上传/下载协议。

## 接口（前缀总览）

| 前端文件 | 接口 |
| --- | --- |
| `frontend/api/scadaApi.ts` | `/iot/scada-asset/{resource,delete-resource,restore-resource,archived,changes,changes/{id}}`、`/iot/scada-asset/symbols{,/delete,/restore,/archived,/changes}` |
| `frontend/published-pages/api.ts` | `/iot/scada-asset/pages/{code}`、`.../{code}/history`、`.../resolve`、`...`（POST 发布）、`.../{code}/rollback` |
| `frontend/project-assets/api-polling.ts` | `/iot/scada-asset/apis/{code}`、`/iot/scada-asset/actions`（`HTTP_REQUEST`） |

管理端 `apiBase` 之后拼接；默认 `/admin-api`，由宿主传入。

## 后端 OpenAPI 文档的读取口

`fetchOpenApiDocument()` 是接口库「同步后端 OpenAPI」的唯一读取口。它走
`HOST_NETWORK_FETCH`（「(url, init) → Response」的物理那一跳，配置中心读运行期配置用的也是它），
**不能**换成平台请求客户端（`EDEN_CLIENT`）的 `get(OPENAPI_DOCS_PATH)`：

| 通道 | 例子 | 能不能读文档 |
| --- | --- | --- |
| 策略层（`EDEN_CLIENT` → `@zjarlin/http`） | `request.get({ url })` | **不能**：会注入会话头并在 401 时刷新；文档端点在鉴权之前发布，读取必须保持匿名 |
| 物理跳（`HOST_NETWORK_FETCH`） | `fetchOpenApiDocument()` | 能：返回裸 JSON，不拆信封 |

不放宽策略层（给 `transport.mjs` 加「没有 code 就原样返回」）也是刻意的：那条判据正是
「端点没部署 / 要登录」与「拿到数据」的分界，而 `{"code":401,...}` 也是 HTTP 200。
回归证据：`tests/openapi-docs.test.mjs`（5 条）。

## 验收

```bash
cd /path/to/<repo>
# 纯函数测试
node --test studio/packages/biz/scada-host/tests/screen-content.test.mjs
# 文档读取口的形状（含「Eden 策略层接受裸文档，但同步仍走匿名物理跳」的回归证据）
node --test studio/packages/biz/scada-host/tests/openapi-docs.test.mjs

# 需要 vue-router 的用例走宿主别名钩子（直跑会报 Cannot find package 'vue-router'）
cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-host/tests/**/*.test.mjs'
```

2026-11-28 本地实测：`openapi-docs.test.mjs` = `# tests 5 / pass 5 / fail 0`；
整个包（`node scripts/scada/run-tests.mjs '../studio/packages/biz/scada/scada-host/tests/**/*.test.mjs'`）
= `# tests 22 / pass 22 / fail 0`。
类型检查与生产打包在 182 TeamCity 执行 `cd ui && bun run typecheck && bun run build`。
