/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`：
 * 「装一个包 = 全部 Controller 自动挂上」的右半边就是下面这一行。
 *
 * 这个文件只做求值与再导出，不写装配逻辑。
 */
export { SqlWorkbenchController } from './controller/sql-workbench-controller.ts'

import { SqlWorkbenchController } from './controller/sql-workbench-controller.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 导出它而不是只写副作用 import，是为了让宿主的用例能真的把类求值一遍
 * （`typeof X === 'function'`）。只有 `export { X } from …` 时，「类名写错」
 * 与「文件被挪走」要到**生成物被 import 那一刻**才炸，而生成物是副作用 import，
 * 报错时机与真实原因之间隔着一层。
 */
export const CONTROLLERS = [SqlWorkbenchController]
