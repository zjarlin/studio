/**
 * 诊断输出的语言。
 *
 * 上游把这个类型放在 `config.ts` 里（那是 CLI 配置模块）。本包没有 CLI，
 * 只留语言这一个概念，所以把它单独拿出来 —— 让 `diagnostics/` 不反向依赖
 * 「配置」这种更上层的概念。
 */
export type OutputLanguage = 'en' | 'zh-CN'
