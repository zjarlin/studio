/**
 * 单 DI 入口：把前端插件与 shared 默认实现汇合到包根。
 *
 * 宿主 `ui/src/host/registrations.ts` 只按包 import 这一条；装包即注册，
 * 不跑市场、装完就不卸的宿主也能直接拿到服务实现。详细说明仍住
 * `frontend/di.ts` 与 `shared/api.ts`。
 */
export * from './frontend/di.ts'
