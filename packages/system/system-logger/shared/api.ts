import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'
import {
  ApiAccessLogService,
  ApiErrorLogService,
  LoginLogService,
  OperateLogService,
  type ApiAccessLogVO,
  type ApiErrorLogVO,
  type LoginLogVO,
  type OperateLogVO
} from './index.ts'

/** 日期选择器返回二元数组，日志 BETWEEN 契约按两个具名参数取值。 */
function dateRangeParams(params: Record<string, unknown>, field: 'beginTime' | 'exceptionTime') {
  const range = params[field]
  if (!Array.isArray(range)) return params
  const endField = field + 'End'
  return { ...params, [field]: range[0], [endField]: params[endField] === undefined ? range[1] : params[endField] }
}

/** 登录日志的 HTTP 默认实现。 */
@Single(LoginLogService)
export class HttpLoginLogService extends LoginLogService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getLoginLogPage(params: PageQuery) {
    return this.request.get<PageResult<LoginLogVO>>({ url: '/system/login-log/page', params })
  }

  exportLoginLog(params: Record<string, unknown>) {
    return this.request.download<Blob>({ url: '/system/login-log/export-excel', params })
  }
}

/** 操作日志的 HTTP 默认实现。 */
@Single(OperateLogService)
export class HttpOperateLogService extends OperateLogService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getOperateLogPage(params: PageQuery) {
    return this.request.get<PageResult<OperateLogVO>>({ url: '/system/operate-log/page', params })
  }

  exportOperateLog(params: Record<string, unknown>) {
    return this.request.download<Blob>({ url: '/system/operate-log/export-excel', params })
  }
}

/** API 访问日志的 HTTP 默认实现。 */
@Single(ApiAccessLogService)
export class HttpApiAccessLogService extends ApiAccessLogService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getApiAccessLogPage(params: PageQuery) {
    return this.request.get<PageResult<ApiAccessLogVO>>({
      url: '/infra/api-access-log/page',
      params: dateRangeParams(params, 'beginTime')
    })
  }

  exportApiAccessLog(params: Record<string, unknown>) {
    return this.request.download<Blob>({
      url: '/infra/api-access-log/export-excel',
      params: dateRangeParams(params, 'beginTime')
    })
  }
}

/** API 错误日志的 HTTP 默认实现。 */
@Single(ApiErrorLogService)
export class HttpApiErrorLogService extends ApiErrorLogService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getApiErrorLogPage(params: PageQuery) {
    return this.request.get<PageResult<ApiErrorLogVO>>({
      url: '/infra/api-error-log/page',
      params: dateRangeParams(params, 'exceptionTime')
    })
  }

  updateApiErrorLogPage(id: number, processStatus: number) {
    return this.request.put({
      url: '/infra/api-error-log/update-status?id=' + id + '&processStatus=' + processStatus
    })
  }

  exportApiErrorLog(params: Record<string, unknown>) {
    return this.request.download<Blob>({
      url: '/infra/api-error-log/export-excel',
      params: dateRangeParams(params, 'exceptionTime')
    })
  }
}
