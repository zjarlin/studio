import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

/** 登录日志行。 */
export interface LoginLogVO {
  id: number
  logType: number
  traceId: number
  userId: number
  userType: number
  username: string
  result: number
  status: number
  userIp: string
  userAgent: string
  createTime: Date
}

/** 操作日志行。 */
export type OperateLogVO = {
  id: number
  traceId: string
  userType: number
  userId: number
  userName: string
  type: string
  subType: string
  bizId: number
  action: string
  extra: string
  requestMethod: string
  requestUrl: string
  userIp: string
  userAgent: string
  creator: string
  creatorName: string
  createTime: Date
}

/** API 访问日志行。 */
export interface ApiAccessLogVO {
  id: number
  traceId: string
  userId: number
  userType: number
  applicationName: string
  requestMethod: string
  requestParams: string
  responseBody: string
  requestUrl: string
  userIp: string
  userAgent: string
  operateModule: string
  operateName: string
  operateType: number
  beginTime: Date
  endTime: Date
  duration: number
  resultCode: number
  resultMsg: string
  createTime: Date
}

/** API 错误日志行。 */
export interface ApiErrorLogVO {
  id: number
  traceId: string
  userId: number
  userType: number
  applicationName: string
  requestMethod: string
  requestParams: string
  requestUrl: string
  userIp: string
  userAgent: string
  exceptionTime: Date
  exceptionName: string
  exceptionMessage: string
  exceptionRootCauseMessage: string
  exceptionStackTrace: string
  exceptionClassName: string
  exceptionFileName: string
  exceptionMethodName: string
  exceptionLineNumber: number
  processUserId: number
  processStatus: number
  processTime: Date
  resultCode: number
  createTime: Date
}

/** 登录日志服务。 */
export abstract class LoginLogService {
  abstract getLoginLogPage(params: PageQuery): Promise<PageResult<LoginLogVO>>
  abstract exportLoginLog(params: Record<string, unknown>): Promise<Blob>
}

/** 操作日志服务。 */
export abstract class OperateLogService {
  abstract getOperateLogPage(params: PageQuery): Promise<PageResult<OperateLogVO>>
  abstract exportOperateLog(params: Record<string, unknown>): Promise<Blob>
}

/** API 访问日志服务。 */
export abstract class ApiAccessLogService {
  abstract getApiAccessLogPage(params: PageQuery): Promise<PageResult<ApiAccessLogVO>>
  abstract exportApiAccessLog(params: Record<string, unknown>): Promise<Blob>
}

/** API 错误日志服务。 */
export abstract class ApiErrorLogService {
  abstract getApiErrorLogPage(params: PageQuery): Promise<PageResult<ApiErrorLogVO>>
  abstract updateApiErrorLogPage(id: number, processStatus: number): Promise<unknown>
  abstract exportApiErrorLog(params: Record<string, unknown>): Promise<Blob>
}
