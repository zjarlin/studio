import { computed, ref, shallowRef } from 'vue'
import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_AUTH, type HostAuthPort, type HostSessionState } from '../../shared/auth.mjs'

export type { HostAuthPort, HostSessionState } from '../../shared/auth.mjs'
export { safeRedirect, sessionFailureOf } from '../../shared/auth.mjs'

/**
 * 会话端口的读取接缝：解析器变化时重新绑定当前实现。
 *
 * 功能包被卸掉、或最小宿主本来就没装 `system-auth` 时，`HOST_AUTH` 不存在，
 * 这里给出「没有会话」的兜底，布局与菜单仍可求值。
 */
const fallbackRevision = ref(0)

const fallback: HostAuthPort = {
  getAccessToken: () => undefined,
  getTenantId: () => undefined,
  hasSession: () => false,
  sessionRevision: fallbackRevision
}

const binding = shallowRef<HostAuthPort>(getServiceOptional(HOST_AUTH) ?? fallback)

onResolverChange(() => {
  binding.value = getServiceOptional(HOST_AUTH) ?? fallback
})

export const sessionRevision = computed(() => binding.value.sessionRevision.value)

export const getAccessToken = (): string | undefined => binding.value.getAccessToken()

export const getRefreshToken = (): string | undefined => binding.value.getRefreshToken?.()

export const getTenantId = (): string | number | undefined => binding.value.getTenantId()

export const getVisitTenantId = (): string | number | undefined => binding.value.getVisitTenantId?.()

export const setVisitTenantId = (id: string | number): void => binding.value.setVisitTenantId?.(id)

export const hasSession = (): boolean => binding.value.hasSession()

export const getSessionState = (): HostSessionState => binding.value.getSessionState?.() ?? {}

export const isHostAuthConfigured = (): boolean => binding.value !== fallback
