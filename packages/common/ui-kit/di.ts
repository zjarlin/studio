// `ui-kit` 是装配壳：通用端口插件由 `@zjarlin/ui-ports` 注册，本包只补
// Element Plus 安装。请求、账号、导航和系统服务分别由各自功能包提供。
export * from '@zjarlin/ui-ports/di'
export { ElementPlusCompiletimePlugin } from './frontend/di.ts'
