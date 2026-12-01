/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 宿主 `backend-ts/scripts/bundle-controllers.ts` 扫 `package.json` 的直接依赖里
 * 谁导出 `./controllers`，把这一组装进 `backend-ts/generated/controllers.generated.ts`；
 * 运行时 `routeAppsOf(root.di.getAll(ApiController))` 一次取齐，组合根里
 * **不出现**任何功能包名（`宿主 AGENTS.md` 的「Controller 自动装载」）。
 *
 * 导出数组而不是只写副作用 import：宿主的用例要能把所有类都求值一遍
 * （`typeof X === 'function'`）。只有 `export { X } from …` 时，「类名写错」
 * 与「文件被挪走」要到生成物被 import 那一刻才炸。
 */
export {
  ApiAccessLogController,
  ApiErrorLogController,
  LoginLogController,
  OperateLogController,
} from './controller/logger-controllers.ts'

import {
  ApiAccessLogController,
  ApiErrorLogController,
  LoginLogController,
  OperateLogController,
} from './controller/logger-controllers.ts'

/** 顺序不影响装载（`getAll` 的结果由模块求值顺序决定，`routeAppsOf` 也不依赖它）。 */
export const CONTROLLERS = [
  OperateLogController,
  LoginLogController,
  ApiAccessLogController,
  ApiErrorLogController,
]
