import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { ApiController, createRoutePlugin, type AnyElysia , defineRuntimeRoutes } from '@zjarlin/platform-http/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { CONFIG_CENTER_PATH } from '../../shared/index.ts'
import { ConnectionSettingsService } from '../connection/connection-settings-service.ts'
import { ConfigCatalogService } from './catalog-service.ts'

@Single(ApiController)
export class ConfigCatalogController extends ApiController {
  readonly routeKey = CONFIG_CENTER_PATH
  private mounted?: AnyElysia

  constructor(
    @inject(ConnectionSettingsService) private readonly settings: ConnectionSettingsService,
    @inject(ConfigCatalogService) private readonly catalog: ConfigCatalogService,
  ) {
    super()
  }

  get routeApp(): AnyElysia | undefined {
    if (!this.settings.available) {
      return undefined
    }
    this.mounted ??= createRoutePlugin<HttpContext>(this.routeKey, (app) => { defineRuntimeRoutes(app)
  .get('', async () => {
          await this.settings.authorize('配置中心')
          const entries = await this.catalog.list()
          return entries
        }, { summary: '读取内置配置与环境覆盖值', tags: ['系统'] })
    return app })
    return this.mounted
  }
}
