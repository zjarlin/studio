/**
 * `@zjarlin/http` 的公开入口。
 *
 * 三层合并成一个包（它们本是同一件事的三段，之前散在两处）：
 *   - `./contract.ts`：端口契约（`HOST_REQUEST_CLIENT` / `HOST_NETWORK_FETCH` / `RequestOptions`）
 *   - `./axios-client/`：策略层实现（认证、租户头、401 无感刷新、错误文案、apiBase 拼接）
 *   - 配置面板（`AxiosConfigPanel.vue` / `useRequestConfiguration`）：调试请求的面板
 *
 * 页面包只应通过 `@zjarlin/http` 取请求门面，不直接依赖 axios。
 */
export * from './contract.ts'
export { defaultMessages, createTranslator } from "./messages.ts";
export {
  errorKey,
  useRequestConfiguration,
} from "./useRequestConfiguration.ts";
export {
  REQUEST_METHODS,
  RequestConfigError,
  buildRequestOptions,
  createConfigInput,
  createSeedState,
  deleteConfig,
  readState,
  saveConfig,
  validateStoredState,
  writeState,
} from "./model.mjs";
export type {
  BuiltRequestOptions,
  KeyValueRow,
  RequestConfig,
  RequestConfigInput,
  RequestConfigState,
  RequestConfigStorage,
  RequestMethod,
  RequestResult,
} from "./model.mjs";
export type {
  RequestConfigurationOptions,
  RequestSender,
  StorageLike,
} from "./ports.ts";
