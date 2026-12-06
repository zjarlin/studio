import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, type RouteApp } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http/shared'
import { PreviewService } from '../service/preview-service.ts'
import { filePreviewRouteApp } from '../route.ts'

/**
 * 万能预览的唯一协议入口。
 *
 * `routeApp` 在构造函数里赋值（不能写成字段初始化器：`super()` → 初始化器 →
 * 参数属性，初始化器阶段 `this.service` 还是 `undefined`）。
 */
@Single(ApiController)
export class FilePreviewController extends ApiController {
  readonly routeKey = '/file-preview'
  readonly routeApp: RouteApp<HttpContext>

  constructor(@inject(PreviewService) private readonly service: PreviewService) {
    super()
    this.routeApp = filePreviewRouteApp(this.service)
  }
}
