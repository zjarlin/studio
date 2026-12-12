/**
 * 包的 DI 入口：把前端半边的市场绑定与 `shared/api.ts` 的 HTTP 默认实现
 * 汇合到同一条 `./di` 契约。
 *
 * 宿主 `ui/src/host/registrations.ts` 只按包 import 这一条；装包即注册，
 * 不跑市场、装完就不卸的宿主也能直接拿到服务实现。
 */
export * from './frontend/di.ts'
