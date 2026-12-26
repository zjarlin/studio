import { reactive, ref, watch, type Ref } from 'vue'
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
import { HOST_ACCOUNT, type HostAccountPort, type HostAccountState } from '@zjarlin/ui-ports/shared/account'
import { HOST_AUTH, type HostAuthPort } from '@zjarlin/ui-ports/shared/auth'
import { HOST_PERMISSION, createPermissionChecks } from '@zjarlin/ui-ports/shared/permission'
import { HOST_ICON_RENDERER } from '@zjarlin/ui-ports/shared/icon-renderer'

type Principal = {
  user: string
  tenant: string
  role: 'admin' | 'operator' | 'viewer'
  homeTenant?: string
  anonymous?: boolean
  /** 后端随会话下发的角色权限码；缺失时 admin 用通配、非 admin 空（fail-closed）。 */
  permissions?: string[]
}

const permissionsOf = (principal: Principal): string[] =>
  principal.role === 'admin' ? ['*:*:*'] : (principal.permissions ?? [])

type SessionLike = {
  principal: Ref<Principal | undefined>
  logout: () => Promise<void>
  switchTenant: (tenant: string) => Promise<void>
}

/**
 * 把壳自己的 `std:auth` 会话接到共享 UI 包消费的 `host:auth` / `host:account` 端口上。
 *
 * 底座顶栏的 `UserMenu` 只认这两个端口：
 * - 未登录（壳的匿名超管）时展示默认头像，点它去 /login；
 * - 已登录时下拉提供「个人中心」与「退出系统」。
 *
 * 这里不改会话行为本身，只做端口适配：判据仍是壳的 principal（anonymous 为未登录）。
 */
export function installHostPorts(session: SessionLike): () => void {
  const revision = ref(0)
  watch(session.principal, () => { revision.value += 1 }, { flush: 'sync' })

  const hasRealSession = (): boolean => {
    const principal = session.principal.value
    return !!principal && principal.anonymous !== true
  }

  const auth: HostAuthPort = {
    getAccessToken: () => undefined,
    getTenantId: () => session.principal.value?.tenant,
    getVisitTenantId: () => session.principal.value?.tenant,
    hasSession: hasRealSession,
    sessionRevision: revision,
    getSessionState: () => {
      const principal = session.principal.value
      if (!principal) return { signedOut: true }
      const signedOut = principal.anonymous === true
      return {
        signedOut,
        userId: principal.user,
        tenantId: principal.tenant,
        visitTenantId: principal.tenant,
        roles: [principal.role],
        permissions: permissionsOf(principal),
      }
    },
  }

  const accountState = reactive<HostAccountState>({
    profile: null,
    permissionInfo: null,
    loading: false,
  })
  watch(
    session.principal,
    (principal) => {
      if (!principal || principal.anonymous === true) {
        accountState.profile = null
        accountState.permissionInfo = null
        return
      }
      accountState.profile = {
        id: 0,
        username: principal.user,
        tenantId: principal.tenant,
        nickname: principal.user,
        email: '',
        mobile: '',
        sex: 0,
        avatar: '',
      }
      accountState.permissionInfo = {
        roles: [principal.role],
        permissions: permissionsOf(principal),
        menus: [],
      }
    },
    { immediate: true, flush: 'sync' },
  )

  // 共享功能包只认 `host:permission`，不会直接读底座自己的 `std:auth`。
  // 未登录会话在这里同样映射为超管权限，否则 `usePermission` 会落到默认拒绝，
  // 即使后端已把匿名请求按管理员放行，页面仍会显示「未获菜单权限」。
  const permission = createPermissionChecks(() => auth.getSessionState?.() ?? {}, () => false)

  const account: HostAccountPort = {
    getState: () => accountState,
    loadProfile: async () => accountState.profile,
    logout: () => session.logout(),
  }

  return installServiceResolver(
    createStaticResolver([
      [HOST_AUTH, auth],
      [HOST_ACCOUNT, account],
      [HOST_PERMISSION, permission],
      // 底座没有接 iconify 的构建管线，`renderSVG` 恒缺省；`ep:*` 由 `@zjarlin/ui-icon`
      // 的 `Icon` 回落到本地 Element Plus 图标组件，其余 iconify 名保持 `span.iconify`。
      [HOST_ICON_RENDERER, { renderSVG: () => undefined }],
    ]),
  )
}
