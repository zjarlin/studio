import type { SystemTransport } from './transport.ts'
import { createApiAccessLogApi } from './infra/apiAccessLog/index.ts'
import { createApiErrorLogApi } from './infra/apiErrorLog/index.ts'
import { createConfigApi } from './infra/config/index.ts'
import { createFileApi } from './infra/file/index.ts'
import { createFileConfigApi } from './infra/fileConfig/index.ts'
import { createAreaApi } from './system/area/index.ts'
import { createDeptApi } from './system/dept/index.ts'
import { createLoginLogApi } from './system/loginLog/index.ts'
import { createLlmApi } from './system/llm/index.ts'
import { createMailAccountApi } from './system/mail/account/index.ts'
import { createMailLogApi } from './system/mail/log/index.ts'
import { createMailTemplateApi } from './system/mail/template/index.ts'
import { createMenuApi } from './system/menu/index.ts'
import { createNoticeApi } from './system/notice/index.ts'
import { createNotifyMessageApi } from './system/notify/message/index.ts'
import { createNotifyTemplateApi } from './system/notify/template/index.ts'
import { createOperateLogApi } from './system/operatelog/index.ts'
import { createOAuth2ClientApi } from './system/oauth2/client.ts'
import { createOAuth2TokenApi } from './system/oauth2/token.ts'
import { createPermissionApi } from './system/permission/index.ts'
import { createPostApi } from './system/post/index.ts'
import { createRoleApi } from './system/role/index.ts'
import { createSmsChannelApi } from './system/sms/smsChannel/index.ts'
import { createSmsLogApi } from './system/sms/smsLog/index.ts'
import { createSmsTemplateApi } from './system/sms/smsTemplate/index.ts'
import { createSocialClientApi } from './system/social/client/index.ts'
import { createSocialUserApi } from './system/social/user/index.ts'
import { createTenantApi } from './system/tenant/index.ts'
import { createTenantPackageApi } from './system/tenantPackage/index.ts'
import { createUserApi } from './system/user/index.ts'
import { createProfileApi } from './system/user/profile.ts'
import { createUserSocialApi } from './system/user/socialUser.ts'
import { createDictTypeApi } from './system/dict/dict.type.ts'
import { createDictDataApi } from './system/dict/dict.data.ts'

/** 装配参数：传输实例由宿主显式提供，服务不读取全局单例。 */
export interface SystemServiceOptions {
  readonly transport: SystemTransport
}

export type ApiAccessLogService = ReturnType<typeof createApiAccessLogApi>
export type ApiErrorLogService = ReturnType<typeof createApiErrorLogApi>
export type ConfigService = ReturnType<typeof createConfigApi>
export type FileService = ReturnType<typeof createFileApi>
export type FileConfigService = ReturnType<typeof createFileConfigApi>
export type AreaService = ReturnType<typeof createAreaApi>
export type DeptService = ReturnType<typeof createDeptApi>
export type LoginLogService = ReturnType<typeof createLoginLogApi>
export type LlmService = ReturnType<typeof createLlmApi>
export type MailAccountService = ReturnType<typeof createMailAccountApi>
export type MailLogService = ReturnType<typeof createMailLogApi>
export type MailTemplateService = ReturnType<typeof createMailTemplateApi>
export type MenuService = ReturnType<typeof createMenuApi>
export type NoticeService = ReturnType<typeof createNoticeApi>
export type NotifyMessageService = ReturnType<typeof createNotifyMessageApi>
export type NotifyTemplateService = ReturnType<typeof createNotifyTemplateApi>
export type OperateLogService = ReturnType<typeof createOperateLogApi>
export type OAuth2ClientService = ReturnType<typeof createOAuth2ClientApi>
export type OAuth2TokenService = ReturnType<typeof createOAuth2TokenApi>
export type PermissionService = ReturnType<typeof createPermissionApi>
export type PostService = ReturnType<typeof createPostApi>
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
export type DictTypeService = ReturnType<typeof createDictTypeApi>
export type DictDataService = ReturnType<typeof createDictDataApi>

/** 前端全部可注入服务的能力面：页面只认接口，不认 URL 与传输实现。 */
export interface SystemServices {
  readonly apiAccessLog: ApiAccessLogService
  readonly apiErrorLog: ApiErrorLogService
  readonly config: ConfigService
  readonly file: FileService
  readonly fileConfig: FileConfigService
  readonly area: AreaService
  readonly dept: DeptService
  readonly loginLog: LoginLogService
  readonly llm: LlmService
  readonly mailAccount: MailAccountService
  readonly mailLog: MailLogService
  readonly mailTemplate: MailTemplateService
  readonly menu: MenuService
  readonly notice: NoticeService
  readonly notifyMessage: NotifyMessageService
  readonly notifyTemplate: NotifyTemplateService
  readonly operateLog: OperateLogService
  readonly oAuth2Client: OAuth2ClientService
  readonly oAuth2Token: OAuth2TokenService
  readonly permission: PermissionService
  readonly post: PostService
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
  readonly dictType: DictTypeService
  readonly dictData: DictDataService
}

/** 一次性装配全部服务；所有模块共享本次传入的 transport。 */
export function createSystemServices(options: SystemServiceOptions): SystemServices {
  return {
    apiAccessLog: createApiAccessLogApi(options.transport),
    apiErrorLog: createApiErrorLogApi(options.transport),
    config: createConfigApi(options.transport),
    file: createFileApi(options.transport),
    fileConfig: createFileConfigApi(options.transport),
    area: createAreaApi(options.transport),
    dept: createDeptApi(options.transport),
    loginLog: createLoginLogApi(options.transport),
    llm: createLlmApi(options.transport),
    mailAccount: createMailAccountApi(options.transport),
    mailLog: createMailLogApi(options.transport),
    mailTemplate: createMailTemplateApi(options.transport),
    menu: createMenuApi(options.transport),
    notice: createNoticeApi(options.transport),
    notifyMessage: createNotifyMessageApi(options.transport),
    notifyTemplate: createNotifyTemplateApi(options.transport),
    operateLog: createOperateLogApi(options.transport),
    oAuth2Client: createOAuth2ClientApi(options.transport),
    oAuth2Token: createOAuth2TokenApi(options.transport),
    permission: createPermissionApi(options.transport),
    post: createPostApi(options.transport),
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
    dictType: createDictTypeApi(options.transport),
    dictData: createDictDataApi(options.transport),
  }
}

/** 宿主 app.provide() 的键；字符串键不引入 Vue 类型，前端宿主可与组件库共用。 */
export const SYSTEM_SERVICES_KEY = 'zjarlin:system-services' as const

/** 在组件 setup 中解析注入的服务；未装配时立即报错。 */
export function resolveSystemServices(
  inject: (key: typeof SYSTEM_SERVICES_KEY, defaultValue?: undefined) => SystemServices | undefined,
): SystemServices {
  const services = inject(SYSTEM_SERVICES_KEY)
  if (!services) {
    throw new Error(
      '[@ui-kit/system-services] 未装配服务：宿主需执行 app.provide(SYSTEM_SERVICES_KEY, createSystemServices({ transport }))',
    )
  }
  return services
}
