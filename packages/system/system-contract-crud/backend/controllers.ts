/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import** 即可，见 `backend-ts/scripts/bundle-controllers.ts`。
 *
 * 三个类，各回答契约的一个面：
 *
 * | 类 | 端点表来自 | 谁实现 |
 * | --- | --- | --- |
 * | `ContractCrudController` | `MODEL:*` 的 `enabledOperations`（九条标准 CRUD） | 本包的通用读/写/Excel |
 * | `ContractOperationController` | `MODEL:*` 的 `customOperations` + `CONTRACT:*` 的 `operations` | **拥有那张表的包**（注册内核） |
 * | `ContractFormController` | 固定一条 `GET /system/contract/form-option` | 本包的 `formOptionOf()` 纯投影 |
 *
 * 分成三个而不是一个：第一个的端点表由 `enabledOperations` 裁剪、基址是 17 张表各自的
 * 前缀；第二个的基址是**每条操作自己的绝对路径**、且「契约有但内核没有」时必须 404；
 * 第三个是**跨表**的元数据查询（`modelCode` 是入参），既不按表注册也不碰数据库。
 * 三套判据没有共同点，合成一个类会让「哪条端点存在」变成多个分支的交互结果。
 * 理由逐条见三个 controller 的文件头。
 */
export { CONTRACT_CRUD_ROUTE_KEY, ContractCrudController } from './controller/contract-crud-controller.ts'
export {
  CONTRACT_OPERATION_ROUTE_KEY,
  ContractOperationController,
} from './controller/contract-operation-controller.ts'
export { CONTRACT_FORM_ROUTE_KEY, ContractFormController } from './controller/contract-form-controller.ts'

import { ContractCrudController } from './controller/contract-crud-controller.ts'
import { ContractOperationController } from './controller/contract-operation-controller.ts'
import { ContractFormController } from './controller/contract-form-controller.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 导出它而不是只写副作用 import，是为了让宿主的用例能真的把所有类都求值一遍
 * （`typeof X === 'function'`）。只有 `export { X } from …` 时，「类名写错」
 * 与「文件被挪走」要到**生成物被 import 那一刻**才炸，而生成物是副作用 import，
 * 报错时机与真实原因之间隔着一层。
 */
export const CONTROLLERS = [ContractCrudController, ContractOperationController, ContractFormController]
