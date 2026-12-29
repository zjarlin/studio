# @zjarlin/http

请求层**一个包**：端口契约 + axios 策略实现。这两件事以前分在 `@ui-kit/http`（门面与错误码）与
`@zjarlin/axios-configuration`（配置面板）两个包里，各自声明 `axios` / `qs` 的 peer ——
合起来之后「要不要请求能力」是一次安装决定。请求配置面板（`AxiosConfigPanel.vue` 与
`useRequestConfiguration`）已随无头化移除，只剩纯函数的请求配置模型与文案。

| 入口 | 内容 |
| --- | --- |
| `.` | 门面：`request`、`createRequest`、错误码与文案 |
| `./contract` | 端口契约：`HOST_REQUEST_CLIENT`、`HOST_NETWORK_FETCH`、`RequestClient` 类型（零运行时依赖） |
| `./client` | 走容器的门面实现（`frontend/axios-client/`） |
| `./service` `./config` `./error-code` | `service.ts` / `config.ts` / `errorCode.ts` 的细分入口 |
| `./model` `./messages` | 请求配置的纯函数模型与默认文案 |

包内**不含**请求实例、API 前缀、路由与应用壳。

## 公开入口

| 导出 | 内容 |
| --- | --- |
| `.` | `frontend/index.ts` 汇总：model 全部函数与消息词条。 |
| `./model` | `frontend/model.mjs` 纯函数：`REQUEST_METHODS`、`RequestConfigError`、`createConfigInput`、`createSeedState`、`validateStoredState`、`saveConfig`、`deleteConfig`、`readState`、`writeState`、`buildRequestOptions`。 |
| `./messages` | `defaultMessages`（`axiosConfig.*` 中文词条）与 `createTranslator(messages)`。 |

另有 `./frontend/*` 与 `./package.json` 直通。
peer 依赖 `qs`。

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

## 验证

```bash
bun test studio/packages/common/infra-ui/http/tests/model.test.mjs   # 纯函数 5 条
```
