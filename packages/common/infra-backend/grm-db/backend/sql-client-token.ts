import type { Token } from '@zjarlin/cordis-ext/backend'
import type { SqlClient } from './contract.ts'

/**
 * 裸 ts-grm 客户端在 DI 容器里的 token。
 *
 * 这里只放 token、不 import 运行时装饰器：本文件会被 `./backend` 根入口转出，
 * 而那个入口也被浏览器侧的夹具引用。若在这里求值 `@zjarlin/cordis-ext/backend`，
 * 浏览器产物就会多背 Inversify 与装饰器反射。
 *
 * 用 `Symbol.for` 而不是 `Symbol()`：同一进程里两次动态 import 必须得到同一个身份，
 * 否则「宿主注册了、业务包解析不到」。
 */
export type SqlClientHandle = SqlClient & {
  /** 当前这一代客户端；跨多次调用需要同一份快照时显式取一次。 */
  current(): SqlClient
}

export const SQL_CLIENT: Token<SqlClientHandle> = Symbol.for('zjarlin.grm.sql-client')
