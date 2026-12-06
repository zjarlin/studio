/**
 * 数据库连接设置的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@ui-kit/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 */
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import {
  DATABASE_SETTINGS_PATH,
  DatabaseSettingsService,
  type ConnectionInput,
  type ConnectionSettings
} from '../shared/index.ts'

@Single(DatabaseSettingsService)
export class HttpDatabaseSettingsServiceImpl extends DatabaseSettingsService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  load(signal?: AbortSignal) {
    return this.request.get<ConnectionSettings>({
      url: DATABASE_SETTINGS_PATH,
      mode: 'api',
      ...(signal === undefined ? {} : { signal })
    })
  }

  save(input: ConnectionInput, signal?: AbortSignal) {
    return this.request.put<ConnectionSettings>({
      url: DATABASE_SETTINGS_PATH,
      mode: 'api',
      data: input,
      ...(signal === undefined ? {} : { signal })
    })
  }

  reset(signal?: AbortSignal) {
    return this.request.delete<ConnectionSettings>({
      url: DATABASE_SETTINGS_PATH,
      mode: 'api',
      ...(signal === undefined ? {} : { signal })
    })
  }
}
