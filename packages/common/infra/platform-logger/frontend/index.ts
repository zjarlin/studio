/**
 * 浏览器侧入口：`console` 落点 + 同一份日志契约。
 *
 * 别名为 `@zjarlin/platform-logger/console`（唯一的前端入口名，不再有 `./frontend`
 * 这个同义路径 —— 同一个符号两条 import 路径，两处各自演进后就会出现
 * 「宿主打印的字段和页面包打印的字段不是一套」）。
 *
 * 契约从这里整体再导出一次，与 `backend/index.ts` 对称：调用点只 import 一个
 * 子路径，就同时拿到 `Logger` / `LogLevel` / `logError` 与工厂函数。
 */
export * from "../shared/index.ts"

export { createConsoleLogger, type ConsoleLoggerOptions } from "./console.ts"
