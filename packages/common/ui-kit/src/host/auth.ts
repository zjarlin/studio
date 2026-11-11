import { ref } from 'vue'

/**
 * 宿主鉴权端口。
 *
 * 页面包不得 import 应用壳的 `@/utils/auth` / `@/store/modules/user`；
 * 登录态、租户、令牌与会话修订号都由宿主在启动时注入。
 * 未注入时返回安全默认值（无会话、无令牌），不会抛错。
 */
export interface HostAuthPort {
  getAccessToken: () => string | undefined
  getRefreshToken?: () => string | undefined
  getTenantId: () => string | number | undefined
  getVisitTenantId?: () => string | number | undefined
  /**
   * 切换被访问租户（仅超管；后端按 `visit-tenant-id` 校验权限）。
   * 实现必须递增 `sessionRevision`，页面与缓存据此重建。
   */
  setVisitTenantId?: (id: string | number) => void
  hasSession: () => boolean
  /** 会话修订号：登录/退出/切租户时变化，组件据此重建。 */
  sessionRevision: { value: number }
}

const fallbackRevision = ref(0)

let port: HostAuthPort = {
  getAccessToken: () => undefined,
  getTenantId: () => undefined,
  hasSession: () => false,
  sessionRevision: fallbackRevision
}

/** 宿主启动时注入自己的鉴权实现。 */
export function configureHostAuth(next: HostAuthPort): void {
  port = next
  sessionRevision = next.sessionRevision
}

export let sessionRevision: { value: number } = fallbackRevision

export const getAccessToken = (): string | undefined => port.getAccessToken()

export const getRefreshToken = (): string | undefined => port.getRefreshToken?.()

export const getTenantId = (): string | number | undefined => port.getTenantId()

export const getVisitTenantId = (): string | number | undefined => port.getVisitTenantId?.()

export const setVisitTenantId = (id: string | number): void => port.setVisitTenantId?.(id)

export const hasSession = (): boolean => port.hasSession()

export const isHostAuthConfigured = (): boolean => port !== undefined
