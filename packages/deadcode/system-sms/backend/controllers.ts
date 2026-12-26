/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`：
 * 它扫 `package.json` 的直接依赖，谁有 `./controllers` 出口就 import 谁，
 * 于是「装一个包 = 全部 Controller 自动挂上」，组合根不认识任何包名。
 *
 * 这个文件只做求值与再导出，不写装配逻辑。装配在宿主组合根（`routeAppsOf`），
 * 路由行为在 `route.ts`，端点编排在 `controller/sms-controllers.ts`。
 */
export {
  SmsCallbackController,
  SmsChannelController,
  SmsLogController,
  SmsTemplateController,
} from './controller/sms-controllers.ts'

import {
  SmsCallbackController,
  SmsChannelController,
  SmsLogController,
  SmsTemplateController,
} from './controller/sms-controllers.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 导出它而不是只写副作用 import，是为了让宿主的用例能真的把所有类都求值一遍
 * （`typeof X === 'function'`）。只有 `export { X } from …` 时，「类名写错」
 * 与「文件被挪走」要到**生成物被 import 那一刻**才炸，而生成物是副作用 import，
 * 报错时机与真实原因之间隔着一层。
 *
 * 顺序不影响装载（`getAll` 的顺序由模块求值顺序决定，`routeAppsOf` 也不依赖它）。
 */
export const CONTROLLERS = [
  SmsChannelController,
  SmsTemplateController,
  SmsLogController,
  SmsCallbackController,
]
