import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { SYSTEM_SERVICES } from '../../shared/system-services.ts'
import { createApiAccessLogApi } from './infra/api-access-log/index.ts'
import { createApiErrorLogApi } from './infra/api-error-log/index.ts'
import { createAreaApi } from './system/area/index.ts'
import { createDeptApi } from './system/dept/index.ts'
import { createLlmApi } from './system/llm/index.ts'
import { createLoginLogApi } from './system/login-log/index.ts'
import { createMenuApi } from './system/menu/index.ts'
import { createNoticeApi } from './system/notice/index.ts'
import { createNotifyMessageApi } from './system/notify/message/index.ts'
import { createNotifyTemplateApi } from './system/notify/template/index.ts'
import { createOAuth2ClientApi } from './system/oauth2/client.ts'
import { createOAuth2TokenApi } from './system/oauth2/token.ts'
import { createOperateLogApi } from './system/operatelog/index.ts'
import { createRoleApi } from './system/role/index.ts'
import { createSmsChannelApi } from './system/sms/sms-channel/index.ts'
import { createSmsLogApi } from './system/sms/sms-log/index.ts'
import { createSmsTemplateApi } from './system/sms/sms-template/index.ts'
import { createSocialClientApi } from './system/social/client/index.ts'
import { createSocialUserApi } from './system/social/user/index.ts'
import { createTenantApi } from './system/tenant/index.ts'
import { createTenantPackageApi } from './system/tenant-package/index.ts'
import { createUserApi } from './system/user/index.ts'
import { createProfileApi } from './system/user/profile.ts'
import { createUserSocialApi } from './system/user/socialUser.ts'
import type { SystemTransport } from './transport.ts'

/** 装配参数：传输实例由宿主显式提供，服务不读取全局单例。 */
export interface SystemServiceOptions {
  readonly transport: SystemTransport
}

export type ApiAccessLogService = ReturnType<typeof createApiAccessLogApi>
export type ApiErrorLogService = ReturnType<typeof createApiErrorLogApi>
export type AreaService = ReturnType<typeof createAreaApi>
export type DeptService = ReturnType<typeof createDeptApi>
export type LoginLogService = ReturnType<typeof createLoginLogApi>
export type LlmService = ReturnType<typeof createLlmApi>
export type MenuService = ReturnType<typeof createMenuApi>
export type NoticeService = ReturnType<typeof createNoticeApi>
export type NotifyMessageService = ReturnType<typeof createNotifyMessageApi>
export type NotifyTemplateService = ReturnType<typeof createNotifyTemplateApi>
export type OperateLogService = ReturnType<typeof createOperateLogApi>
export type OAuth2ClientService = ReturnType<typeof createOAuth2ClientApi>
export type OAuth2TokenService = ReturnType<typeof createOAuth2TokenApi>
/**
 * 授权（角色-菜单 / 数据范围 / 用户-角色）**不在**这里。
 *
 * 五条端点属于 `system-user` 功能包，契约是 `@zjarlin/system-user-ui/shared` 的
 * `PermissionService`、HTTP 默认实现在同包 `shared/api.ts`（`exports['./di']`）。
 * 页面按 `useService(PermissionService)` 取实现。2026-11-29 起本聚合不再提供
 * `permission` 成员：留着它就等于给「绕过功能包直连旧协议」留一条合法通道，
 * 而第一个照抄的人会把两个真源同时写活。
 */
export type RoleService = ReturnType<typeof createRoleApi>
export type SmsChannelService = ReturnType<typeof createSmsChannelApi>
export type SmsLogService = ReturnType<typeof createSmsLogApi>
export type SmsTemplateService = ReturnType<typeof createSmsTemplateApi>
export type SocialClientService = ReturnType<typeof createSocialClientApi>
export type SocialUserService = ReturnType<typeof createSocialUserApi>
export type TenantService = ReturnType<typeof createTenantApi>
export type TenantPackageService = ReturnType<typeof createTenantPackageApi>
export type UserService = ReturnType<typeof createUserApi>
export type ProfileService = ReturnType<typeof createProfileApi>
export type UserSocialService = ReturnType<typeof createUserSocialApi>

/** 尚未迁入自治功能包的旧页面接口。 */
export interface SystemServices {
  readonly apiAccessLog: ApiAccessLogService
  readonly apiErrorLog: ApiErrorLogService
  readonly area: AreaService
  readonly dept: DeptService
  readonly loginLog: LoginLogService
  readonly llm: LlmService
  readonly menu: MenuService
  readonly notice: NoticeService
  readonly notifyMessage: NotifyMessageService
  readonly notifyTemplate: NotifyTemplateService
  readonly operateLog: OperateLogService
  readonly oAuth2Client: OAuth2ClientService
  readonly oAuth2Token: OAuth2TokenService
  readonly role: RoleService
  readonly smsChannel: SmsChannelService
  readonly smsLog: SmsLogService
  readonly smsTemplate: SmsTemplateService
  readonly socialClient: SocialClientService
  readonly socialUser: SocialUserService
  readonly tenant: TenantService
  readonly tenantPackage: TenantPackageService
  readonly user: UserService
  readonly profile: ProfileService
  readonly userSocial: UserSocialService
}

/** 仅为旧页面装配服务，复用本次传入的 transport。 */
export function createSystemServices(options: SystemServiceOptions): SystemServices {
  return {
    apiAccessLog: createApiAccessLogApi(options.transport),
    apiErrorLog: createApiErrorLogApi(options.transport),
    area: createAreaApi(options.transport),
    dept: createDeptApi(options.transport),
    loginLog: createLoginLogApi(options.transport),
    llm: createLlmApi(options.transport),
    menu: createMenuApi(options.transport),
    notice: createNoticeApi(options.transport),
    notifyMessage: createNotifyMessageApi(options.transport),
    notifyTemplate: createNotifyTemplateApi(options.transport),
    operateLog: createOperateLogApi(options.transport),
    oAuth2Client: createOAuth2ClientApi(options.transport),
    oAuth2Token: createOAuth2TokenApi(options.transport),
    role: createRoleApi(options.transport),
    smsChannel: createSmsChannelApi(options.transport),
    smsLog: createSmsLogApi(options.transport),
    smsTemplate: createSmsTemplateApi(options.transport),
    socialClient: createSocialClientApi(options.transport),
    socialUser: createSocialUserApi(options.transport),
    tenant: createTenantApi(options.transport),
    tenantPackage: createTenantPackageApi(options.transport),
    user: createUserApi(options.transport),
    profile: createProfileApi(options.transport),
    userSocial: createUserSocialApi(options.transport),
  }
}

/** 旧页面共用的系统服务 Bean；传输端口由容器注入，服务对象只创建一次。 */
@Single(SYSTEM_SERVICES)
export class SystemServicesBean {
  static readonly cordisValue = (value: SystemServicesBean) => ({ value })

  constructor(@inject(HOST_REQUEST_CLIENT) transport: RequestClient) {
    Object.assign(this, createSystemServices({ transport }))
  }
}

/** 旧页面共用宿主按请求端口装配的同一组服务。 */
export const resolveSystemServices = (): SystemServices => useService(SYSTEM_SERVICES)
