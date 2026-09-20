import { appConfig } from '@/config'
import { ref, shallowRef } from 'vue'
import { sameSessionIdentity, sessionIsActive } from '@/features/account/session.mjs'
export { safeRedirect } from '@/features/account/session.mjs'

export interface SessionState {
  mode?: 'demo' | 'api'
  signedOut?: boolean
  userId?: number
  accessToken?: string
  tenantId?: string | number
  permissions?: string[]
  roles?: string[]
}

export const SESSION_STORAGE_KEY = `${appConfig.appId}:session`

const readSession = (): SessionState => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as SessionState)
      : {}
  } catch (error) {
    console.warn('无法读取登录会话。', error)
    return { signedOut: true }
  }
}

const session = shallowRef<SessionState>(readSession())
export const sessionRevision = ref(0)
export const getSessionState = (): SessionState => session.value
export const hasSession = (): boolean => sessionIsActive(appConfig.dataMode, session.value)
export const getAccessToken = (): string => getSessionState().accessToken ?? ''
export const getTenantId = (): string => String(getSessionState().tenantId ?? '')

const writeSession = (value: SessionState): void => {
  // 先持久化再发布状态；存储失败必须让调用方知晓，避免刷新后意外恢复会话。
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(value))
  session.value = value
  sessionRevision.value += 1
}

export const saveApiSession = (value: SessionState): void => {
  writeSession({ ...value, mode: 'api', signedOut: false })
}

export const updateSessionPermissions = (permissions: string[], roles: string[]): void => {
  if (
    JSON.stringify(session.value.permissions ?? []) === JSON.stringify(permissions) &&
    JSON.stringify(session.value.roles ?? []) === JSON.stringify(roles)
  ) {
    return
  }
  const value = { ...session.value, permissions, roles }
  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(value))
  session.value = value
}

export const invalidateSession = (): void => {
  try {
    writeSession({ signedOut: true })
  } catch (error) {
    session.value = { signedOut: true }
    sessionRevision.value += 1
    throw error
  }
}

window.addEventListener('storage', (event) => {
  if (event.key === SESSION_STORAGE_KEY || event.key === null) {
    const next = readSession()
    const identityChanged = !sameSessionIdentity(session.value, next)
    session.value = next
    if (identityChanged) {
      sessionRevision.value += 1
    }
  }
})
