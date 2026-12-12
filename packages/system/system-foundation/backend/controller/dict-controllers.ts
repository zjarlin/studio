import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type AnyElysia } from '@zjarlin/platform-http/backend'
import { FoundationService } from '../service.ts'
import { FoundationWriteService } from '../service/foundation-write.ts'
import { configHttpPlugin, dictDataHttpPlugin, dictTypeHttpPlugin } from '../route.ts'

/**
 * 字典与系统参数的三个 Controller。
 *
 * ## 为什么是三个薄类，而不是让三个工厂函数自带路由表
 *
 * `route.ts` 里那三个工厂（`dictDataHttpPlugin` / `dictTypeHttpPlugin` / `configHttpPlugin`）
 * 保持原样：它们的入参是 `FoundationApi`，用例直接传 stub 就能测端点形状，
 * 不需要容器、不需要库。**Controller 只负责「我是谁、我从容器要什么」**，
 * 路由行为一个字都不重复 —— 三个类的 `routeApp` 就是把已注入的服务转发给工厂。
 *
 * 这是 `studio/AGENTS.md`「Controller 只声明路由长这样」的落地：装配与行为分家，
 * 于是「加一个端点」只改 `route.ts`，「让它自动挂上」只改这里。
 *
 * ## 三个 Controller 共享两个服务实例
 *
 * `FoundationService`（读）与 `FoundationWriteService`（写）都是 `@Single()`，
 * 三个 `@inject` 各拿到同一个实例 —— 与迁移前宿主
 * `const foundation = root.di.get(FoundationService)` 再传三次完全等价。
 *
 * 读写分两个类而不是一个：Kotlin 侧就是 `SystemFoundationQueriesImpl`（读）与
 * `PersistentCrudOperations`（写）两条，合并会让 15 个读方法旁边躺着 5 个写方法，
 * 而它们的连接表面不同（读只有 `queries`，写要 `transaction` / `updatesIn` /
 * `deletesIn`）—— 合成一个类的后果是读侧也拿到了那几把刀。
 */
@Single(ApiController)
export class DictDataController extends ApiController {
  readonly routeKey = '/system/dict-data'
  readonly routeApp: AnyElysia

  constructor(
    @inject(FoundationService) private readonly foundation: FoundationService,
    @inject(FoundationWriteService) private readonly write: FoundationWriteService,
  ) {
    super()
    // 构造函数里赋值，不能写成字段初始化器：TS 的求值顺序是
    // `super()` → 字段初始化器 → 参数属性赋值，字段初始化器阶段
    // `this.foundation` 还是 `undefined`（`ApiController` 的实现要点第 2 条）。
    this.routeApp = dictDataHttpPlugin(this.foundation, this.write)
  }
}

@Single(ApiController)
export class DictTypeController extends ApiController {
  readonly routeKey = '/system/dict-type'
  readonly routeApp: AnyElysia

  constructor(
    @inject(FoundationService) private readonly foundation: FoundationService,
    @inject(FoundationWriteService) private readonly write: FoundationWriteService,
  ) {
    super()
    this.routeApp = dictTypeHttpPlugin(this.foundation, this.write)
  }
}

@Single(ApiController)
export class ConfigController extends ApiController {
  readonly routeKey = '/infra/config'
  readonly routeApp: AnyElysia

  constructor(
    @inject(FoundationService) private readonly foundation: FoundationService,
    @inject(FoundationWriteService) private readonly write: FoundationWriteService,
  ) {
    super()
    this.routeApp = configHttpPlugin(this.foundation, this.write)
  }
}
