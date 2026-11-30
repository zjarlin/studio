# OpenAPI 工作台

`@zjarlin/openapi-workbench` 是一个**无框架的纯 TypeScript** 包：把 OpenAPI 3.1 文档投影成可操作的接口模型，并负责请求构造、真实执行、响应解析与 TypeScript 请求代码生成。不含 Vue、Element Plus 或任何 UI 组件，也不读 DOM 之外的宿主状态（只有下载文件和 `window.location` 两处浏览器 API）。

## 导出面

[frontend/index.ts](frontend/index.ts) 只有 5 行，全部是 `export *`，因此下面 5 个模块的公开符号都从包根可用：

```ts
export * from './api-client'
export * from './openapi'
export * from './studio-openapi'
export * from './typescript-codegen'
export * from './types'
```

包 `exports` 只有 `"."`，没有子路径入口；想只用其中一块也得从包根 import（tree-shaking 交给消费方的打包器）。

## 五个能力

### 1. `types.ts` —— 数据模型（无逻辑）

OpenAPI 文档的子集（`ApiDocument` / `ApiPathItem` / `ApiOperationDocument` / `ApiSchema` / `ApiParameter` / `ApiRequestBody` / `ApiResponse` / `ApiSecurityScheme`），加上投影后的运行时模型（`ApiOperation` / `ApiOperationAddress` / `ApiGroup`），以及 UI 侧的输入输出类型：`ApiRequestInput`（含 `pathValues` / `queryValues` / `headerValues` / `bodyText` / `bodyFile` / `multipartValues` / `accessToken`）、`ApiMultipartValues`、`ApiResponseState`（`status` / `durationMs` / `body` / `applicationCode` / `file` / `curl` / `redactedCurl`），还有代码生成偏好 `ApiCodePreferences`、`ApiHistoryEntry` 等。

自定义扩展位固定四个：`x-lowcode-contract`、`x-lowcode-transport`、`x-permission`、`x-lowcode-reference`（`targetModelCode` / `propertyName`）。

### 2. `openapi.ts` —— 文档投影（纯函数）

| 函数 | 作用 |
| --- | --- |
| `collectApiOperations(document)` | 遍历 `paths`，合并 path 级与 operation 级参数（operation 覆盖），按 `operationId`+契约指纹去重（同契约的多个路径别名合并进 `addresses`），并按 `path`/`method` 排序。同时产出 `metadataIssues`（缺名称 / 缺分组 / 缺响应）。 |
| `groupApiOperations(document, operations)` | 按 `tags` 分组，一个 operation 可进多个组，组名取 `document.tags` 的描述。 |
| `schemaSample(schema, document)` | 生成请求示例：优先 `example` → `default` → 解 `$ref`（带循环保护）→ `enum[0]` → `oneOf/anyOf[0]` → `allOf` 合并 → 数组取单元素 → 对象递归 → 标量默认值。 |
| `requestBodySample` / `requestContentType` / `requestBodySchema` | 选媒体类型（JSON 优先，其次 `multipart/form-data`，再取第一个）、出示例文本、出 schema。 |
| `multipartFields` / `requestFormFields` | 把 multipart / `x-www-form-urlencoded` 的 schema 投影成表单字段（含 `required`），`$ref` 已解开。 |
| `fileReferenceFields` | 非 multipart 请求里，`x-lowcode-reference.targetModelCode === 'storedFile'` 的字段投影成「先上传再引用」的文件字段，绑定 `uploadOperationId = uploadFileWithId`。 |
| `responseSchema` / `responseDocumentation` | 取指定状态码（缺省 200 → 第一个）的响应 schema；或把全部状态码连同响应头（类型、说明、示例）整理成文档结构。 |
| `schemaRows(schema, document)` | 把嵌套 schema 摊平成带 `path` / `depth` / `required` / `description` 的行，供表格展示。 |

### 3. `api-client.ts` —— 请求构造与执行

- `executeApiRequest(input, { fetcher, now })`：校验必填 path 参数与必填 body（multipart 必填字段缺失直接抛中文错误）→ 拼 URL → 造 body → 造 headers → `fetch` → 读响应。返回 `ApiResponseState`，附带耗时、响应头、`applicationCode`/`applicationMessage`（自动从响应体里认业务码）、下载文件信息，以及 **两份 curl**（`curl` 原文 + `redactedCurl` 脱敏版，敏感头替换为 `***`）。
- body 形态按 content-type 分派：`application/octet-stream` 传 `bodyFile`；`x-www-form-urlencoded` 用 `URLSearchParams`（数组展开为重复 key、拒绝 File）；`multipart/form-data` 用 `FormData`（**不手写 boundary**）；JSON 会先 `JSON.parse` 校验再原样发送；`GET`/`HEAD` 不发送 body。
- 二进制响应（按 content-type 与 operation 判定）读成 blob，文件名取 `content-disposition`，缺失时按路径回退。
- `buildRequestUrl` / `buildApiUrl` / `resolveApiPathMode` / `isBusinessOperation`：处理「文档路径已含应用前缀」与「文档路径是相对的」两种部署形态。`resolveApiPathMode` 看 `baseUrl` 的 pathname 是否能被文档里的某个 path 前缀命中；`buildApiUrl` 在 `relative` 模式做**尾/头段去重拼接**，`rooted` 模式直接用文档路径。`isBusinessOperation` 用来区分业务接口与框架/基础设施接口。
- `downloadApiResponseFile(file)`：造 object URL 触发 `<a download>`，随后 `revokeObjectURL`。

### 4. `studio-openapi.ts` —— 文档加载

- `resolveStudioApiBaseUrl(value, browserOrigin, defaultApiBase)`：把配置的 API 地址解析成浏览器可访问的地址。空值返回 `''`；相对路径按 backend 地址解析；配置里写 `localhost`/`127.0.0.1` 但浏览器在局域网时，改写成 backend 的 protocol/host/port（这是 Studio 里「后端元数据写回环、浏览器在另一台机器」的场景）；显式外部地址原样保留。
- `loadStudioOpenApi(config, options)`：带重试地 `fetch` `openApiUrl`，可注入 `fetcher` / `wait` / `attempts` / `retryDelayMs` / `onRetry`；业务路由 404 不重试，临时 HTTP 失败才重试。未配置地址时抛出 `<displayName> 未配置 API 访问地址`。

### 5. `typescript-codegen.ts` —— 请求代码生成

- `generateTypeScriptRequest(operation, document, preferences)`：为单个 operation 生成可直接粘进项目的 TS 请求函数，含 import、类型声明、函数体三块。支持 `axios` 与 `alova` 两个客户端（`ApiCodePreferences.client`），实例名 / import 路径 / import 形态（`default` / `named` / `none`）都可配，非法标识符会回落到默认值。
- 覆盖点：path/query/header 参数与必填性、JSON body、multipart `FormData`、二进制响应（`responseType: 'blob'` 或 alova 的 `Blob`）、响应类型声明、`/Api|Contract|Controller|Service` 后缀 operationId 的名字收敛、TS 保留字规避。
- `DEFAULT_API_CODE_PREFERENCES`（默认 axios + `@/config/axios` 的 `request`）与 `defaultApiFunctionName(operation)` 是配套的缺省值。

## 与 `@zjarlin/online-openapi-ui` 的分工

| | `@zjarlin/openapi-workbench` | `@zjarlin/online-openapi-ui` |
| --- | --- | --- |
| 形态 | 纯 TS 函数库，**零 Vue** | Vue 3 + Element Plus 组件包 |
| 输入 | OpenAPI 3.1 文档对象 | Postman 式「接口资产」（方法+URL+头+体），支持 OpenAPI/curl 导入 |
| 用途 | 文档投影、请求构造/执行、响应解析、代码生成 | 接口库整页 UI（卡片矩阵、编辑、导入、试读、轮询取值） |
| 网络 | 自己 `fetch`（可注入 fetcher） | 包内**不发 HTTP**，全部走宿主注入的 `ApiLibraryPorts` |

前者是「把文档变成可执行请求」的计算层，后者是「让人在界面上管理并调用接口」的 UI 层；两者不互相依赖。

## 验证

`package.json` 里的真实脚本（仓库根 `studio/` 也有同名转发）：

```sh
cd studio && bun run --cwd packages/common/infra-backend/openapi-workbench test        # vitest run
cd studio && bun run --cwd packages/common/infra-backend/openapi-workbench typecheck   # tsc --noEmit
```

测试在 [test/](test/) 下四个文件、共 34 个用例：`openapi.test.ts`（投影与分组、参数合并、别名去重、multipart/文件引用、响应文档）、`api-client.test.ts`（URL 前缀规则、Bearer 与请求头优先级、三种 body、必填校验、二进制下载、curl 生成）、`studio-openapi.test.ts`（回环地址改写、业务 404 不重试、临时失败重试）、`typescript-codegen.test.ts`（axios/alova 两套渲染、multipart 可选体、保留字、二进制下载）。测试环境是 `jsdom`（[vitest.config.ts](vitest.config.ts)），生成代码的正确性用 `typescript` 编译器 API 校验。
