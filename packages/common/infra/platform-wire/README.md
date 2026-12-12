# @zjarlin/platform-wire

**线协议编解码**。只认字节、字符串与 `URLSearchParams`；不认识 `Request`、
不认识路由声明、不认识租户。唯一依赖是 `@zjarlin/json-kit`（纯函数）。

| 文件 | 能力 | 为什么在协议层 |
| --- | --- | --- |
| `backend/url-codec.ts` | Ktor 兼容的百分号解码：`ktorDecodeUrlPathPart` / `ktorDecodeUrlQueryComponent` / `parseKtorSearchParams` / `decodeUtf8LikeJdk` / `KtorUrlDecodeException` | `decodeURIComponent` 与 Ktor 在「非法 UTF-8」上判据相反（Ktor 替换成 U+FFFD，前者抛错）；`URLSearchParams` 对坏百分号静默成功而 JVM 回 400 |
| `backend/multipart.ts` | RFC 7578 解析 + Ktor `PartData` 语义：`parseMultipartFormData` / `parseMultipartBody` / `isMultipartContentType` / `boundaryOf` / `MultipartPart` | `Response.formData()` 会给 `File.type` 补 `;charset=utf-8`，落库后与 JVM 不一致；part 头必须按 UTF-8 解码 |
| `shared/numbers.ts` | JSON 数字原文保真：`parseJsonPreservingNumbers` / `parseJsonTextPreservingNumbers` / `jsonNumberValue` / `jsonTokenText` / `jacksonNumberText` / `javaDoubleText` | 19 位整数经 `JSON.parse` 会被舍到邻近值；JVM 侧小数一律过 `Double.toString()` 写 |

## 两个入口

- `@zjarlin/platform-wire/backend`：服务端入站（URL 解码、multipart）与数字保真，后端实现继续从这里取。
- `@zjarlin/platform-wire/shared`：浏览器可用的数字保真子集。`shared/numbers.ts` 只做 JSON token 原文保真，
  不碰 Node API；功能包的 `shared/*` 用它，避免为了两个纯函数 import 整个 `backend/` 入口。

## 为什么单独成包（2026-12-07 从 `platform-http` 拆出）

拆之前 `iot-rule`（现并入 `iot-alert`）为了解析一段 MQTT 报文里的 19 位整数，要在依赖图里写上
`@zjarlin/platform-http` —— 一个带 `elysia` 与 `@zjarlin/aspectt` 的 HTTP 包。
`mqtt-ts` / `opcua-ts` 这类协议包要复用时更直接：它们与服务器框架毫无关系。

## 它不依赖契约包

multipart 的两条 400 文案是语义错误，但这里**不** import
`platform-http-contract` 的 `platformError`：那会让「解码」对「错误模型」产生
上行依赖。改为进程级可替换的错误工厂：

```ts
// 宿主装配期（`platform-http` 的 installRouteAppDefaults() 已经这样做）
const release = installMultipartErrorFactory((message) => platformError('validation', message))
```

默认实现与 `platformError('validation', …)` 同形（`kind` / `status` / `message`），
所以单独使用本包时错误对象仍然可被 `isPlatformError()` 认出。

## 验证

```bash
bun test tests
bun x tsc --noEmit -p tsconfig.json
```
