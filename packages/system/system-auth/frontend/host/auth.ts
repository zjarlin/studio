import { computed, ref, shallowRef } from 'vue'
import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_AUTH, type HostAuthPort } from '../../shared/session.mjs'

export type { HostAuthPort } from '../../shared/session.mjs'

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

export const getSessionState = (): { userId?: number | string; roles?: string[]; permissions?: string[] } =>
  binding.value.getSessionState?.() ?? {}

export const isHostAuthConfigured = (): boolean => binding.value !== fallback
