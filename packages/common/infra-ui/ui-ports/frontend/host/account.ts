import { reactive } from 'vue'
import { getServiceOptional, onResolverChange } from '@zjarlin/cordis-ext/resolver'
import {
  HOST_ACCOUNT,
  type HostAccountPort,
  type HostAccountProfile,
  type HostAccountState
} from '../../shared/account.ts'

export type {
  HostAccountPort,
  HostAccountProfile,
  HostAccountState,
  HostPermissionInfo
} from '../../shared/account.ts'

const fallbackState = reactive<HostAccountState>({
  profile: null,
  permissionInfo: null,
  loading: false
})

const fallback: HostAccountPort = {
  getState: () => fallbackState,
  loadProfile: async () => null,
  logout: async () => {}
}

const current = (): HostAccountPort => getServiceOptional(HOST_ACCOUNT) ?? fallback

let binding = current()

onResolverChange(() => {
  binding = current()
})

/** 当前账号快照；`system-auth` 缺席时是稳定的空快照，模板仍可安全读取。 */
export const getAccountState = (): HostAccountState => binding.getState()

export const loadProfile = (options?: { force?: boolean }): Promise<HostAccountProfile | null> =>
  binding.loadProfile(options)

export const logout = (): Promise<void> => binding.logout()
