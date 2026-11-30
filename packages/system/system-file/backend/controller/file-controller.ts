import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import { FileApplicationService } from '../service/file-application.ts'
import { FileUploadProgressService } from '../service/upload-progress.ts'
import { fileRouteApp } from '../route.ts'

/**
 * 系统文件的 Controller。
 *
 * ## 与其它功能包的 Controller 同一个形态
 *
 * `@Single(ApiController)` + `@inject` 两个服务 + 构造期建 `routeApp`。宿主组合根只需要
 * `root.di.useService(StoredFileController).routeApp`，不必知道这个包有几个服务、
 * 它们的构造顺序是什么（`backend-ts/scripts/bundle-controllers.ts` 扫
 * `package.json` 的 `./controllers` 出口，副作用 import 就把这条 Controller 求值了）。
 *
 * ## 为什么只有一个 Controller，而 Kotlin 侧也只有一个
 *
 * Kotlin 的 `StoredFileController` 只装了 8 条自己写的端点，通用 CRUD 一条都没注册
 * （见 `contract.ts` 文件头）—— 所以这里也没有「读一个 Controller + 写一个
 * Controller」的拆分：那不是本模块的形状。`upload-progress*` 两条虽然在语义上属于
 * 进度服务，但它们的 `routeKey` 与前缀和其他六条相同，拆出去只会让适配器的前缀匹配
 * 多一个候选、让「哪些端点在这个模块下」需要看两个文件。
 *
 * ## 两个服务都是 `@Single`
 *
 * `FileApplicationService` 与 `FileUploadProgressService` 各一个实例，被这一个
 * `@inject` 拿到 —— 与迁移前宿主 `root.di.useService(FileApplicationService)` 再传进去等价。
 * 读侧与写侧不拆：本模块的读（`find` / `findContent` / `readContent*`）全部嵌在
 * 上传去重与内容响应里，没有独立的读端点可以自成一条路径。
 */
@Single(ApiController)
export class StoredFileController extends ApiController {
  readonly routeKey = '/infra/file'
  readonly routeApp: RouteApp<HttpContext>

  constructor(
    @inject(FileApplicationService) private readonly service: FileApplicationService,
    @inject(FileUploadProgressService) private readonly progress: FileUploadProgressService,
  ) {
    super()
    // 构造函数里赋值，不能写成字段初始化器：TS 的求值顺序是
    // `super()` → 字段初始化器 → 参数属性赋值，字段初始化器阶段
    // `this.service` 还是 `undefined`（`ApiController` 的注释里有同一条）。
    this.routeApp = this.defineRoutes()
  }

  private defineRoutes(): RouteApp<HttpContext> {
    return fileRouteApp(this.service, this.progress)
  }
}
