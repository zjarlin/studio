/**
 * `/system/area` 的功能包后端入口。
 *
 * 按 Kotlin 的分层摆：`controller/`（端点编排）、`service/`（业务与读写）、
 * `model/`（行形状与命令形状）。Controller 只认 Service，Service 只认连接与契约，
 * Model 谁都可以 import 但它自己不含逻辑 —— 与
 * `lib/system/area/.../generated/{dto}` + `controller/AreaController.kt`
 * 是同一套切法。
 *
 * 后端半边对外的**唯一**出口：测试与宿主只从这里取。
 */
export { AreaController } from './controller/area-controller.ts'
export {
  AreaService,
  AREA_SERVICE,
  areaIdOf,
  buildAreaBreadcrumb,
  buildAreaTree,
  validateParentChange,
} from './service/area-service.ts'
export type { AreaApi, AreaDbConnection, AreaDbSession } from './service/area-service.ts'
export type {
  AreaBreadcrumb,
  AreaChangeParentCommand,
  AreaMoveCommand,
  AreaNode,
} from './model/area-model.ts'
