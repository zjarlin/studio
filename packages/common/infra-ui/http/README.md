# @zjarlin/http

请求层**一个包**：端口契约 + axios 策略实现 + 请求配置面板。这三件事以前分在
`@ui-kit/http`（门面与错误码）与 `@zjarlin/axios-configuration`（配置面板）两个包里，
各自声明 `axios` / `qs` 的 peer —— 合起来之后「要不要请求能力」是一次安装决定。

| 入口 | 内容 |
| --- | --- |
| `.` | 门面：`request`、`createRequest`、错误码与文案 |
| `./contract` | 端口契约：`HOST_REQUEST_CLIENT`、`HOST_NETWORK_FETCH`、`RequestClient` 类型（零运行时依赖） |
| `./client` | 走容器的门面实现（`frontend/axios-client/`） |
| `./service` `./config` `./error-code` | `service.ts` / `config.ts` / `errorCode.ts` 的细分入口 |
| `./AxiosConfigPanel.vue` | 请求配置面板：路径 + 请求头 + Query + JSON body |
| `./model` `./messages` | 面板的纯函数模型与默认文案 |

可复用的**请求配置面板**：编辑路径、请求头、Query 参数与 JSON 请求体，存在宿主给的存储里，
「发送」时调用宿主注入的请求客户端。包内**不含**请求实例、API 前缀、路由与应用壳。

## 公开入口

| 导出 | 内容 |
| --- | --- |
| `.` | `frontend/index.ts` 汇总：`useRequestConfiguration`、`errorKey`、model 全部函数、三个端口类型、消息词条。 |
| `./model` | `frontend/model.mjs` 纯函数：`REQUEST_METHODS`、`RequestConfigError`、`createConfigInput`、`createSeedState`、`validateStoredState`、`saveConfig`、`deleteConfig`、`readState`、`writeState`、`buildRequestOptions`。 |
| `./messages` | `defaultMessages`（`axiosConfig.*` 中文词条）与 `createTranslator(messages)`。 |
| `./AxiosConfigPanel.vue` | props `t`/`request`/`storageKey`/`storage`/`config?`/`compact?`，事件 `configSave`、`result`。 |

另有 `./frontend/*` 与 `./package.json` 直通；`KeyValueEditor.vue`、`ResponsePanel.vue` 也从 `frontend/` 取。
peer 依赖 `vue ^3.5.0`、`element-plus ^2.9.0`（`ElMessageBox` 确认框）。

## 宿主注入的端口

```ts
interface RequestSender {                            // 只这四个方法，不绑定 axios 实例或前缀
  get(o: BuiltRequestOptions): Promise<unknown>;  post(o: BuiltRequestOptions): Promise<unknown>
  put(o: BuiltRequestOptions): Promise<unknown>;  delete(o: BuiltRequestOptions): Promise<unknown>
}
interface StorageLike { getItem(key: string): string | null; setItem(key: string, value: string): void }
interface RequestConfigurationOptions {
  request: RequestSender;  t: (key: string) => string;  storageKey: string
  storage: StorageLike                               // 必填；由宿主或画布文档注入
  initialConfig?: RequestConfigInput | null          // 已存配置，初始化表单
  onConfigSave?: (config: RequestConfigInput) => void
  onResult?: (data: unknown) => void
}
```

`BuiltRequestOptions = { url; mode: "api"; headers; params: Record<string, string | string[]>; data? }`。

## 最小使用

```vue
<script setup lang="ts">
import AxiosConfigPanel from '@zjarlin/http/AxiosConfigPanel.vue'
import { defaultMessages, createTranslator } from '@zjarlin/http/messages'
import type { StorageLike } from '@zjarlin/http'
import request from '@zjarlin/http/client'           // 宿主请求层：容器里需已绑 HOST_REQUEST_CLIENT
const { storage } = defineProps<{ storage: StorageLike }>()
const t = createTranslator(defaultMessages)
const sender = { get: (o) => request.get(o), post: (o) => request.post(o),
                 put: (o) => request.put(o), delete: (o) => request.delete(o) }
</script>
<template><AxiosConfigPanel :t="t" :request="sender" :storage="storage" storage-key="demo.request-config" compact /></template>
```

只要逻辑不要 UI：`useRequestConfiguration(opts)` 返回 `state/form/formRef/result/methods/bodyDisabled/rules`
与 `resetForm/loadConfig/selectConfig/save/send/removeConfig`，`state`（`{version, configs}`）与 `editingId`/`saving`/`sending` 都是独立 ref。

## 持久化与校验

- 结构 `{ version: 1, configs: RequestConfig[] }`，键名由宿主 `storageKey` 决定，包内不写死。
- 存储是必填宿主端口。图元不读取 `window.localStorage`；宿主可用画布文档、内存适配器或应用壳安全封装实现 `StorageLike`。
- `readState`：`getItem` 为 `null` 用空种子；解析或校验失败**抛错**（`axiosConfig.errors.storageInvalid`），
  不静默降级；`writeState` 先 `validateStoredState` 再落盘。
- 每条需 `id`、`updatedAt`（ISO 字符串）、`name`（1–60 字，不区分大小写不重名）、`url` 必须以 `/` 开头且
  禁 `//`、`://`、`?`、`#`、空白、`..`，≤500 字。
- 请求头名匹配 token 字符集并按大小写不敏感去重；Query 允许同名多值，`buildRequestOptions` 合并为数组；行数 ≤ 50。
- `bodyText` 非空须是合法 JSON，GET 不带请求体（切 GET 清空）；值禁含 `\r\n\0`。
- `RequestConfigError.key` 即 i18n 键；`errorKey(err)` 把其它错误折成 `axiosConfig.errors.operationFailed`。

## 与宿主的关系

`ui/` **当前未安装**：`ui/package.json` 无此依赖，`ui/src` 无引用，唯一痕迹是
`ui/scripts/verify-retired-route.mjs` 断言旧路由 `#/examples/axios-configuration` 已退役回 `/home`。
它供开发者工具类页面（图纸节点 `config.request`、接口调试）复用；接入时宿主声明 `file:` 依赖 +
`vite.config.ts` alias，包内代码无需改动。

`proof/` 不是应用启动入口，也不会在启动时弹出配置界面。它是一个隔离的浏览器验收夹具，
只用内存 `StorageLike` 验证面板的渲染、保存、重开和卸载行为；生产宿主是否展示它、把它放进
哪个设置页，必须由宿主插件显式装配。应用壳的个性化设置统一走
`@ui-kit/config/application` 的设置中心，修改后的完整快照由宿主序列化后保存到用户偏好后台。

## 验证

```bash
node --test studio/packages/common/infra-ui/http/tests/model.test.mjs   # 纯函数 5 条
cd ui && npm run typecheck                                                 # vue-tsc 覆盖本包源码
```

组件运行态由包内 proof 独立构建并用真实 Chrome 验收；本地可做编辑与静态核对，
浏览器实测在 182 构建机执行：

```bash
cd studio/packages/common/infra-ui/http/proof
pnpm install --no-lockfile
pnpm run typecheck
node --test ../frontend/model.test.mjs
AXIOS_PROOF_OUTPUT=/tmp/axios-configuration-proof node verify.mjs
```

`verify.mjs` 会记录 `AxiosConfigPanel.vue` 源码 SHA256、完整构建产物聚合 SHA256 与入口
bundle SHA256，并覆盖内存 `StorageLike` 读写、同文档卸载重开、缺 storage 的精确异常、
`window.localStorage` 零访问、页面错误及外部请求审计。当前页面脚本在
`proof/verify.mjs`，证据写到 `AXIOS_PROOF_OUTPUT` 指定目录。
