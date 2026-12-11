# @zjarlin/online-openapi-ui

赋予应用「在线调用接口」能力的通用前端包：维护一份 Postman 式的接口资产
（方法 + URL + 请求头 + 请求体），支持 OpenAPI / curl 导入、单次试读与图元式的取值轮询。

组态不是这个包的所有者，只是第一个消费方：`scada-ui` 用 `ApiLibraryPanel` 做接口库页面，
用 `fetchApiValues` 做画面上的「按接口取值」，自己的 `project-assets/api-polling.ts` 只剩协议翻译。
任何应用只要有「资产库」和「能发请求的服务端」，注入端口就能复用同一份编辑器与取值语义。

## 依赖方向

```
ui (宿主) ──► studio/packages/biz/scada-ui ──► studio/packages/common/components/online-openapi
                                                        │
                                                        └─ 端口注入回宿主（保存 / 删除 / 调用）
```

- 包内**不认识任何业务项目、租户或租户头**：上下文标识只是一个 `contextId` 字符串。
- 包内**不发 HTTP**：保存、删除、真实调用都走 `ApiLibraryPorts`，
  请求头、凭据、origin 白名单、超时全在宿主服务端（JVM 侧见 `studio/lib/common/online-openapi`）。
- Element Plus 与 Vue 由宿主提供（`peerDependencies`），包不重复安装。

## 入口

| 导出 | 用途 |
| --- | --- |
| `ApiLibraryPanel` | 接口库整页：卡片矩阵、搜索、分页、新建、编辑、测试、导入、删除。props `contextId` / `assets` / `ports` / `disabled`，事件 `assets` / `dirty` / `saving`。 |
| `ApiAssetCard` | 矩阵里的单张接口卡片（方法、名称/标识、URL、说明、编辑/删除）。 |
| `ApiEditDialog` / `ApiImportDialog` / `CurlImportDialog` | 单接口编辑器、OpenAPI 3.x / Swagger 2 导入、粘贴 curl 建接口。编辑器里**标识不可输入**：新建时随「名称」按拼音派生、编辑时沿用库里的值。 |
| `apiCodeFromName` / `API_CODE_MAX_LENGTH` | 名称 → 接口标识的纯函数（`设备清单` → `sheBeiQingDan`，重名加序号，上限 80 对齐后端 `PLAIN_CODE`）；`useApiLibrary` 在新建与 curl 建接口时用它填 `code`。**唯一例外**是 OpenAPI / curl 文档自带 `operationId`：此时按文档标识落库，重导入才能对上同一批接口。 |
| `ApiFieldProbe` | 试读一次真实响应，把字段摊平成可点选的路径（props `code` / `contextId` / `currentPath` / `invoke`，事件 `pick`）。 |
| `useApiLibrary(io)` | 面板的状态与动作；容器若已有自己的布局，可只用它。 |
| `fetchApiValues` / `evaluateBinding` | 画面/看板按接口取值：同一接口只请求一次，再按各自 `path` 或取值脚本摊平。IO 为 `ApiPollingIo{ invoke, run, maxSteps }`。 |
| `validateApiContent` | 接口内容校验，与 JVM 侧 `OnlineOpenApiContent.validate` 同一套规则。 |
| `parseOpenApiDocument` / `openApiContent` | OpenAPI / Swagger 文档 → 接口草稿。 |
| `parseCurl` / `curlDraft` | curl 命令 → 接口草稿（纯函数，离线可用）。 |
| `readValuePath` / `flattenPaths` / `chartValueFrom` / `runApiScript` 等 | 取值路径与脚本的纯函数，配 `test/*.test.mjs`。 |
| `matrixPage` / `API_MATRIX_PAGE_SIZES` | 矩阵分页切片（越界页码自动收敛，空列表仍是一页），配 `test/api-matrix.test.mjs`。 |

## 为什么是矩阵不是表格

接口资产的识别点是「方法 + 名称 + URL」这组短信息，表格的固定列宽会把长 URL 压成省略号，
运维要判断「这条是不是我要的接口」得先改窗口宽度。卡片矩阵按内容自适应（宽屏 5 列、1200px 4 列、
900px 3 列，容器更窄时自动单列），URL 换行展示完整地址，方法用左侧色条 + 标签区分（GET 蓝、
POST 绿、PUT/PATCH 橙、DELETE 红），一屏 24 张、可分页，309 条也能扫。

## 宿主需要实现的端口

```ts
interface ApiLibraryPorts {
  invoke(input: { code: string; variables: Record<string, unknown> }): Promise<ApiInvocation | undefined>
  save(write: ApiAssetWrite): Promise<ApiAsset[]>
  archive(input: { id: string; expectedRevision: string }): Promise<ApiAsset[]>
  /** 可选：AI 整理 curl；没注入时对话框只保留本地解析 */
  refineCurl?(curl: string): Promise<unknown>
}
```

`ApiAsset.content` 只存协议字段 `{ method, url, headers, body, description }`，
不含凭据；`{{name}}` 占位符在调用时由宿主替换。

## 引入方式

`ui/vite.config.ts` 有显式别名（与 `tsconfig.json` 的 paths 同源），
因为本包被 studio 内的 biz 包反向引用，软链展开后子路径导出解析不到：

```ts
{ find: '@zjarlin/online-openapi-ui', replacement: pathResolve('../studio/packages/common/components/online-openapi/frontend') }
```

## 验证

```shell
node --test test/*.test.mjs   # 100 项：取值路径、curl 解析、OpenAPI 导入、后端同步计划、内容规则一致性、矩阵分页
```

类型检查与构建随宿主 `ui` 一起跑（`bun x --no-install vue-tsc`、`bun run build`）。

矩阵布局与卡片外壳复用 `@zjarlin/ui-kit` 的 `CardMatrix` / `ContentCard`，宿主需提供该 peer 及 `@ui-kit` 源码别名。

## 宿主相对接口与图元请求桥

接口资产缺省 `transport: 'external'`，原 HTTP(S) 服务端网关行为不变。`transport: 'host'` 使用当前宿主已注入的请求客户端，保留当前登录、租户及目标业务端点鉴权；地址必须是 `/` 开头的根相对业务路径，不接受 origin、双斜杠、反斜杠、目录穿越或片段。host 声明不允许 `headers`、`body`、凭据和任意客户端选项。

```json
{"transport":"host","method":"GET","url":"/iot/items/{{id}}","params":"{{params}}"}
{"transport":"host","method":"POST","url":"/iot/items","data":"{{data}}"}
```

`params` / `data` 是 JSON 模板。完整 `"{{key}}"` 保留变量原 JSON 类型；可以嵌套在对象与数组中。URL 占位符仅接受标量并逐项编码一次；缺变量直接拒绝，永不执行源码表达式。`hostApiRequest` 只返回 method/url/params/data，变量中的同名字段不会成为客户端配置。

画布作者通过 `await scada.invokeApi(code, variables)` 请求，成功得到宿主客户端已解包的 JSON 业务值（外部非 JSON 响应为字符串）；业务错误、超时、身份切换、文档变化和卸载均拒绝 Promise。宿主按当前会话重新读取已保存 API code，不接受作者指定 URL；iframe 仍为 `sandbox="allow-scripts"`，网络 CSP 不放宽。旧 `invokeProjectApi` 的轮询调用仍保留 status/body 输出契约。

模型验证：`node --test studio/packages/common/components/online-openapi/test/*.test.mjs`。浏览器验证在宿主目录运行 `CHROME_EXECUTABLE=<chrome> node scripts/verify-host-symbol-api.mjs`；`HOST_API_NEGATIVE=1` 只在验收转换中丢弃 params，应使 GET 参数具名检查失败。隔离 HTTP 夹具不能替代生产权限验收。

## 后端 OpenAPI 同步（`ports.fetchOpenApi`）

接口库不再只能靠人贴一份 JSON：宿主注入一个可选端口，面板上就出现「同步后端 OpenAPI」。

```ts
interface ApiLibraryPorts {
  // …save / archive / invoke…
  /** 拉本应用后端实时生成的 OpenAPI 文档（裸 JSON，不套信封）。没注入时不显示同步按钮。 */
  fetchOpenApi?(): Promise<unknown>
}
```

组态的接法（`WorkshopPanel.vue`，一行）：

```ts
fetchOpenApi: () => fetchOpenApiDocument()
```

### 这个端口不能交给「要求信封」的请求客户端

`fetchOpenApiDocument()`（`@scada-host/api/http`）走的是宿主的**物理那一跳**
`HOST_NETWORK_FETCH`，不是 `canvasRequest()`。

理由是一条实测过的缺陷：`canvasRequest()` 拿到的是宿主策略层（`@zjarlin/http` →
`ui-kit/config/axios/transport.mjs`），它对每个响应都要求 `{code,data,msg}`，拿不到 `code`
就抛 `API 响应缺少业务状态码 code。`。而文档端点**故意**是裸 JSON。于是
`fetchOpenApi: () => canvasRequest().get({ url: OPENAPI_DOCS_PATH })` 会在第一个请求上失败，
症状是点「同步后端 OpenAPI」永远弹一句缺业务状态码 —— 那句文案会让人去查后端，
实际是前端把裸文档当成信封在读。回归证据在
`studio/packages/biz/scada/scada-host/tests/openapi-docs.test.mjs`。

**不放宽策略层**：给 `transport.mjs` 加「没有 code 就原样返回」，等于让所有业务端点都接受裸响应，
而那条判据正是「端点没部署 / 要登录」与「拿到数据」的分界（`{"code":401,...}` 也是 HTTP 200）。

路径常量 `OPENAPI_DOCS_PATH` 是 `/studio/api/openapi/v3/api-docs`，**不带** `/admin-api`
—— 前缀由 `fetchOpenApiDocument()` 从 `canvasApiBase()` 补。后端那条端点由
`host/plugins.ts` 在适配器之前旁路发布，不套信封、不需要令牌、可被 `OPENAPI_DOCS_ENABLED=false` 关掉。

### 为什么同步另有一套投影，不复用导入

导入（`openApiOperations`）产出的是**外部**接口：`servers[0].url` 拼进 URL、查询参数拼成 `?a={{a}}`、
请求体写进 `body`。后端的端点不是那样调的：

| 项 | 导入（外部） | 同步（宿主） |
| --- | --- | --- |
| URL | `servers[0].url` + 路径 | 只留路径（前缀由宿主客户端补） |
| 查询参数 | URL 里的 `?a={{a}}` | `params` 对象模板 |
| 请求体 | `body` 文本 | `data` JSON 模板 |
| `headers` | 允许 | **禁止**（`transport: 'host'` 的校验器刻意关掉） |

所以同步用 `openapi-sync.mjs` 的 `hostDraftsOf` / `hostContentOf`，而不是放宽校验器 ——
放宽等于把「资产能改写认证头」这个口子重新打开。

### 同步语义

`openApiSyncPlan(drafts, assets, { limit })` 是纯函数，只回答「要做什么」，不写库：

| 情况 | 归类 | 动作 |
| --- | --- | --- |
| 后端有、库里没有（标识与地址都没命中） | `create` | 新建（受 `limit` 约束，超出的进 `skipped`） |
| 两边都有、指纹一致 | `unchanged` | 跳过（**不写库**：写一次就推进聚合修订，所有画布下次保存收到假 409） |
| 两边都有、指纹不同 | `conflict` | 报告，**保留库里的版本** |
| 标识不同、但 `method + url` 相同 | `alias` | 报告「库里已有同地址」，**不重复建**（见下节） |
| 库里有、后端没有（标识与地址都没命中） | `stale` | 报告，**不删除** |

指纹（`apiContentFingerprint`）只比能决定一次请求的字段：方法、URL、transport、headers、params、
data、body、说明。`logic` 与 `testVariables` **不参与** —— 那两样是使用者加的，算进去会让
「有人给接口写了一段逻辑」变成一条永远消不掉的冲突。

`unchanged` 与 `conflict` 的分界就是「人改过没有」。这个功能上线的前提是**不覆盖人工修改**：
接口资产上的占位符、说明和调用逻辑直接决定画面事件取到什么值，静默覆盖不会报错，
只会在下次轮询时读到空值。

### 为什么还要一个 `alias`（地址键）

只按 `code` 比对时，同一端点会被建两份。根因是**两边各自都合理**：内置九条用语义化手写标识
（`scada_page_read` / `page_api_07bf0a60bd2125c436e2`，配 `params: '{{params}}'` 整块模板），
而文档里的标识只能由路由推导成 `operationId`（`get_iot_scada_asset_pages_code`）。

2026-11-28 对 573 operation 的真实后端实测（同一份库、修复前后）：

```text
修复前：create 483  unchanged 8  stale 9      ← 同一地址建两份，内置 9 条还被报「后端已无」
修复后：create 491  unchanged 0  alias 9  stale 0  skipped 73   （全新租户）
        第二次同步：create 0  unchanged 491  alias 9  stale 0
```

地址键是 `method + url`（见 `addressOf`）：方法不同不算同一端点（`GET /x` 与 `POST /x` 是两条）；
地址命中就不再建，也不报「后端已无」—— 那个地址还在，删掉它会让画面事件的取值路径悬空。

**不在后端把内置接口改成 `operationId`**：那九条的标识与内容被画面事件、`layout` 与历史快照按
`code` 引用（`scada_page_read` 这类名字直接写在首页模板里），改标识等于让既有租户的绑定悬空。
这条规则只活在前端的比对里，不动任何一侧的标识。

### 配置

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `OPENAPI_DOCS_ENABLED` | `true` | `false` 时文档端点回 404 信封 |
| `APP_VERSION` | `0.1.0` | 文档的 `info.version` |
| `APP_NAME` / `APP_ID` | — | 文档的 `info.title`（`APP_NAME` 优先） |

三个都是 `Env` 的**动态键**（`env.get('KEY')` 的泛型重载 / `envValue` 读取），
加一行环境变量或配置中心即可，不需要改 TypeScript schema。
