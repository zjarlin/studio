import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { DriverHostPort, type DriverPreviewBody } from '../shared/index.ts'
import { receiveDriverPreviewBody } from './preview.ts'
import { visibleDriverDirectoryForRequest } from './runtime/directory.ts'

/** 驱动域对设备域 Controller 的实现；数据库连接由容器提供。 */
@Single(DriverHostPort)
export class DriverHostPortImpl extends DriverHostPort {
  constructor(@inject(GRM_DB) private readonly db: Pick<Db, 'connection' | 'client' | 'registerModels'>) {
    super()
  }

  visibleDrivers() {
    return visibleDriverDirectoryForRequest(this.db)
  }

  readPreviewBody(rawBody: string, contentType: string | null): DriverPreviewBody {
    return receiveDriverPreviewBody(rawBody, contentType)
  }
}
