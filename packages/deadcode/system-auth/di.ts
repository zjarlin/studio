/**
 * 包的 DI 入口：认证会话、请求客户端与权限插件都在 `frontend/di.ts`。
 *
 * `exports['./di']` 指向包根，宿主按包 import 这一条；认证包不再把
 * `./di` 直接指向前端目录，避免被误读成服务端装配。
 */
export * from './frontend/di.ts'
