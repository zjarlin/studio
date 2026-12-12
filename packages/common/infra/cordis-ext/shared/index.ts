// 共享入口：**只**转出与宿主无关的 DI 装饰器、token 与 provider 登记契约。
//
// 为什么需要它：功能包的 `shared/api.ts` 是两侧编译同一份代码的 HTTP 默认实现，
// 它需要 `@Single` / `@inject`，但不需要（也不该拿到）Cordis 宿主入口
// `@zjarlin/cordis-ext/backend` —— 浏览器/移动侧 import 后端入口正是
// `frontend-architecture-check` 的 `plugin-backend-import` 要拦的依赖方向。
//
// 这里刻意不转出 `InversifyBackend` / `InversifyUi` / `apply`：
// 入口只表达「共享契约」，宿主桥接仍归各自的 `/backend`、`/frontend`。
export {
  Component,
  createToken,
  decoratedProviderModule,
  decoratedProviders,
  Provides,
  Single,
  type DecoratedProviderRegistration,
} from '../backend/providers.ts'
export {
  inject,
  multiInject,
  optionalInject,
  unmanaged,
} from '../backend/injection.ts'
export type { ServiceToken, Token } from '../backend/tokens.ts'
