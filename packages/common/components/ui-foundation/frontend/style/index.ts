/**
 * 样式与视觉：CSS 变量写入、颜色换算、设计命名空间前缀、不安全子资源拦截。
 *
 * 入口只为「一次拿同组多个符号」服务；要单个文件时仍写 `@zjarlin/ui-foundation/style/<file>`，
 * 不要写包内相对路径。
 */
export * from './css.ts'
export * from './color.ts'
export * from './design.ts'
export * from './insecure-asset.ts'
