import { appConfig } from '@/config'

interface SessionState {
  accessToken?: string
  tenantId?: string | number
  permissions?: string[]
  roles?: string[]
}

export const SESSION_STORAGE_KEY = `${appConfig.appId}:session`

export const getSessionState = (): SessionState => {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SESSION_STORAGE_KEY) || '{}')
    return value && typeof value === 'object' ? (value as SessionState) : {}
  } catch (error) {
    console.warn('无法读取登录会话。', error)
    return {}
  }
}

export const getAccessToken = (): string => getSessionState().accessToken ?? ''
export const getTenantId = (): string => String(getSessionState().tenantId ?? '')
