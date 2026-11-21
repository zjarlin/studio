import { reactive } from 'vue'

/**
 * 宿主当前登录用户端口。
 *
 * 页面包（如 system-user 的个人中心）需要读当前用户昵称/头像，并在修改后让宿主
 * 立即刷新顶栏。这里只暴露最小写模型，宿主把 pinia store 的等价方法注入进来，
 * 包内不再 import 宿主的 `@/store/modules/user`。
 */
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

let port = fallback

/** 宿主启动时注入自己的用户 store（`useUserStore` 直接传宿主的同名函数）。 */
export function configureHostUser(next: HostUserPort): () => void {
  port = next
  return () => {
    if (port === next) port = fallback
  }
}

export const useUserStore = (): HostUserStoreLike => port.useUserStore()
