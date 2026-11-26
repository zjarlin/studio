import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 宿主当前登录用户端口。
 *
 * 与曾经一道下沉到 `shared/` 的几个端口同一个理由（那个已搬到 `@zjarlin/system-dict-ui`）：最低使用方是 `@ui-kit/host/user`
 * （页面包读昵称/头像、改完让顶栏立即刷新），契约留在 `system-user/shared` 会让
 * `common/ui-kit → system/system-user` 成为上行边，参与 9 包环。
 * `@zjarlin/system-user-ui/shared` 仍按原名 re-export。
 */
export const HOST_USER: Token<HostUserPort> = Symbol.for('host:user')

export interface HostUserProfile {
  id: number | string
  avatar: string
  nickname: string
  deptId?: number | string
  [key: string]: unknown
}

export interface HostUserStoreLike {
  user: HostUserProfile
  setUserNicknameAction?: (nickname: string) => unknown
  setUserAvatarAction?: (avatar: string) => unknown
}

export interface HostUserPort {
  useUserStore: () => HostUserStoreLike
}
