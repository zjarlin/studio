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
| `ApiEditDialog` / `ApiImportDialog` / `CurlImportDialog` | 单接口编辑器、OpenAPI 3.x / Swagger 2 导入、粘贴 curl 建接口。 |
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
node --test test/*.test.mjs   # 54 项：取值路径、curl 解析、OpenAPI 导入、内容规则一致性、矩阵分页
```

类型检查与构建随宿主 `ui` 一起跑（`npx vue-tsc`、`pnpm run build`）。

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
