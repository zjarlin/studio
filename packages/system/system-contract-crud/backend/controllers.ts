/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`。
 *
 * 只有**一个**类：18 个基址由契约目录驱动，写在 `routeApps` 里而不是拆成
 * 18 个薄壳类（理由见 `controller/contract-crud-controller.ts` 的文件头）。
 */
export { CONTRACT_CRUD_ROUTE_KEY, ContractCrudController } from './controller/contract-crud-controller.ts'

import { ContractCrudController } from './controller/contract-crud-controller.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 导出它而不是只写副作用 import，是为了让宿主的用例能真的把所有类都求值一遍
 * （`typeof X === 'function'`）。只有 `export { X } from …` 时，「类名写错」
 * 与「文件被挪走」要到**生成物被 import 那一刻**才炸，而生成物是副作用 import，
 * 报错时机与真实原因之间隔着一层。
 */
export const CONTROLLERS = [ContractCrudController]
