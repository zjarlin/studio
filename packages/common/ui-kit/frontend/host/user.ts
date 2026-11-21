import { reactive } from 'vue'
import { onResolverChange, resolveService } from '@zjarlin/cordis-ext/resolver'
import { HOST_USER, type HostUserProfile, type HostUserStoreLike, type HostUserPort } from '@zjarlin/system-user-ui/shared'

/**
 * 宿主当前登录用户端口。
 *
 * 页面包（如 system-user 的个人中心）需要读当前用户昵称/头像，并在修改后让宿主
 * 立即刷新顶栏。宿主把等价 store 绑定到 `HOST_USER`，包内不再 import 宿主的
 * `@/store/modules/user`。
 */
export type { HostUserProfile, HostUserStoreLike, HostUserPort } from '@zjarlin/system-user-ui/shared'

const fallbackUser = reactive<HostUserProfile>({
  id: 0,
  avatar: '',
  nickname: '',
  deptId: 0
})

const fallbackStore: HostUserStoreLike = {
  user: fallbackUser,
  setUserNicknameAction: (nickname: string) => {
    fallbackUser.nickname = nickname
  },
  setUserAvatarAction: (avatar: string) => {
    fallbackUser.avatar = avatar
  }
}

const fallback: HostUserPort = {
  useUserStore: () => fallbackStore
}

const current = (): HostUserPort => resolveService(HOST_USER) ?? fallback

let port: HostUserPort = current()

/** 宿主用户 store 更换后重新指向新实现（`HOST_USER` 绑定由 system-user 插件完成）。 */
onResolverChange(() => {
  port = current()
})

export const useUserStore = (): HostUserStoreLike => port.useUserStore()
