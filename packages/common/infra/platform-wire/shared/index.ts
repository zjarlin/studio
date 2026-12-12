// 浏览器可用的线协议子集。
//
// `numbers.ts` 只做 JSON 数字 token 的原文保真（`JSON.rawJSON` 标记 + Jackson 写法），
// 不碰 Node API、multipart 或路由对象，浏览器与 Node 两侧编译同一份代码。
// multipart / Ktor URL 解码仍只从 `@zjarlin/platform-wire/backend` 取 —— 它们属于服务端入站。
export {
  jacksonNumberText,
  javaDoubleText,
  jsonNumberValue,
  jsonSourceFidelityAvailable,
  jsonTokenText,
  parseJsonPreservingNumbers,
  parseJsonTextPreservingNumbers,
} from './numbers.ts'
