/**
 * 上传内容的 SHA-256（十六进制小写，64 位）。
 *
 * ## 为什么用 `crypto.subtle` 而不是 `node:crypto`
 *
 * 本包的宿主有两种形态：`backend-ts`（Bun）与「前后端不分离」的单机包
 * （同一份代码可能在浏览器里被 import 到）。`node:crypto` 在后者是**编译期**
 * 就解析不到的东西；`globalThis.crypto.subtle` 两边都有（Bun 与所有现代浏览器）。
 *
 * ## 与 JVM 的一处偏差：整份进内存
 *
 * Kotlin 侧是 `DigestOutputStream` 边读边算（`stageFile()` 把流写进临时文件，
 * 顺手算完）。这里拿到的是**已经整份在内存里的字节**——`platform-http` 的
 * `readRawBytes()` 就是一次 `arrayBuffer()`。所以峰值内存是 `2 × 文件大小`
 * （原始字节 + `digest()` 内部的副本），上限仍是 `MAX_FILE_SIZE_BYTES`。
 *
 * 换成流式要改的是**通道形状**（`rawBody` 从 `Uint8Array` 变成 `ReadableStream`），
 * 那是 `platform-http` 的设计决定，不该由文件模块单方面改。台账已记账。
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
