/**
 * 通用枚举：只有仍在被消费的 5 个（状态、菜单类型、数据权限、社交平台、API 错误日志处理状态）。
 *
 * 入口只为「一次拿同组多个符号」服务；要单个文件时仍写 `@zjarlin/ui-foundation/enum/<file>`，
 * 不要写包内相对路径。
 */
export * from './constants.ts'
