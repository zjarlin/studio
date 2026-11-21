import { computed, ref, shallowRef } from 'vue'

/**
 * 页面可用的会话端口；独立图元只注入脱敏租户快照，不导入浏览器会话实现。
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

const fallback: HostAuthPort = {
  getAccessToken: () => undefined,
  getTenantId: () => undefined,
  hasSession: () => false,
  sessionRevision: fallbackRevision
}

const binding = shallowRef(fallback)

/** 宿主绑定的会话可以随当前插件释放。 */
export function configureHostAuth(next: HostAuthPort): () => void {
  binding.value = next
  return () => {
    if (binding.value === next) binding.value = fallback
  }
}

export const sessionRevision = computed(() => binding.value.sessionRevision.value)

export const getAccessToken = (): string | undefined => binding.value.getAccessToken()

export const getRefreshToken = (): string | undefined => binding.value.getRefreshToken?.()

export const getTenantId = (): string | number | undefined => binding.value.getTenantId()

export const getVisitTenantId = (): string | number | undefined => binding.value.getVisitTenantId?.()

export const setVisitTenantId = (id: string | number): void => binding.value.setVisitTenantId?.(id)

export const hasSession = (): boolean => binding.value.hasSession()

export const isHostAuthConfigured = (): boolean => binding.value !== fallback
