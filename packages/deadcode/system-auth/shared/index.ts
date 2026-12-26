/**
 * system-auth 的共享契约入口。
 *
 * 会话形状与判定函数仍在 `session.mjs`（浏览器与服务端共用）；这里只做公开出口，
 * 让 `exports['./shared']` 指向一个稳定的 `shared/index.ts`。
 */
export * from './session.mjs'
