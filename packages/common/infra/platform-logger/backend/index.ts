/**
 * 后端（Bun / Node）侧入口：写 stdout/stderr 的 NDJSON 出口。
 *
 * 浏览器**不能** import 本文件：它用 `process.stdout` / `process.stderr`，
 * Vite 不会为浏览器注入 `process` polyfill（宿主 `vite.config.ts` 只把
 * `process.env` define 成 `{}`），模块求值期就会 `ReferenceError`。
 * 前端请用 `@zjarlin/platform-logger/console`。
 *
 * 契约（类型 + 档位 / 保留字 / 归一辅助）在这里整体再导出一次，两个落点都写
 * `export * from "../shared"` —— 这样「后端只多一个工厂、前端只多一个工厂」是
 * 结构事实，而不是靠人记得在两侧各补一行导出。少补一行的症状是「换一边用
 * `logError` 就编译不过」，会诱使人在调用点手抄一份 `errorName`。
 */
export * from "../shared/index.ts"

export { createStdoutLogger, stringifyLogRecord, type StdoutLoggerOptions } from "./stdout.ts"
