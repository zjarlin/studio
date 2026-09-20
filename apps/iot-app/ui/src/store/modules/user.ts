import { store } from '@/store'
import { defineStore } from 'pinia'
import { getAccessToken, removeToken } from '@/utils/auth'
import { CACHE_KEY, useCache, deleteUserCache } from '@/hooks/web/useCache'
import { getInfo, loginOut } from '@/api/login'
import { resolveApiFileUrl } from '@/utils/filePath'

const { wsCache } = useCache()

interface UserVO {
  id: number
  avatar: string
  nickname: string
  deptId: number
}

interface UserInfoVO {
  // USER 缓存
  permissions: Set<string>
  roles: string[]
  isSetUser: boolean
  user: UserVO
}

interface UserInfoRespVO {
  permissions: string[]
  roles: string[]
  user: UserVO
  menus?: unknown[]
}

const isValidUserInfo = (userInfo: unknown): userInfo is UserInfoRespVO => {
  if (!userInfo || typeof userInfo !== 'object') {
    return false
  }
  const data = userInfo as Partial<UserInfoRespVO>
  return Array.isArray(data.permissions) && Array.isArray(data.roles) && !!data.user
}

export const useUserStore = defineStore('admin-user', {
  state: (): UserInfoVO => ({
    permissions: new Set<string>(),
    roles: [],
    isSetUser: false,
    user: {
      id: 0,
      avatar: '',
      nickname: '',
      deptId: 0
    }
  }),
  getters: {
    getPermissions(): Set<string> {
      return this.permissions
    },
    getRoles(): string[] {
      return this.roles
    },
    getIsSetUser(): boolean {
      return this.isSetUser
    },
    getUser(): UserVO {
      return this.user
    }
  },
  actions: {
    async setUserInfoAction() {
      if (!getAccessToken()) {
        this.resetState()
        return null
      }
      const cachedUserInfo = wsCache.get(CACHE_KEY.USER)
      let userInfo = isValidUserInfo(cachedUserInfo) ? cachedUserInfo : null
      if (!userInfo) {
        userInfo = await getInfo()
      } else {
        // 特殊：在有缓存的情况下，进行加载。但是即使加载失败，也不影响后续的操作，保证可以进入系统
        try {
          const latestUserInfo = await getInfo()
          if (isValidUserInfo(latestUserInfo)) {
            userInfo = latestUserInfo
          }
        } catch (error) {}
      }
      if (!isValidUserInfo(userInfo)) {
        deleteUserCache()
        removeToken()
        this.resetState()
        return null
      }
      userInfo.user.avatar = resolveApiFileUrl(userInfo.user.avatar)
      this.permissions = new Set(userInfo.permissions)
      this.roles = userInfo.roles
      this.user = userInfo.user
      this.isSetUser = true
      wsCache.set(CACHE_KEY.USER, userInfo)
      wsCache.set(CACHE_KEY.ROLE_ROUTERS, userInfo.menus || [])
      return userInfo
    },
    async setUserAvatarAction(avatar: string) {
      const userInfo = wsCache.get(CACHE_KEY.USER)
      const resolvedAvatar = resolveApiFileUrl(avatar)
      this.user.avatar = resolvedAvatar
      if (!isValidUserInfo(userInfo)) {
        return
      }
      userInfo.user.avatar = resolvedAvatar
      wsCache.set(CACHE_KEY.USER, userInfo)
    },
    async setUserNicknameAction(nickname: string) {
      const userInfo = wsCache.get(CACHE_KEY.USER)
      this.user.nickname = nickname
      if (!isValidUserInfo(userInfo)) {
        return
      }
      userInfo.user.nickname = nickname
      wsCache.set(CACHE_KEY.USER, userInfo)
    },
    async loginOut() {
      await loginOut()
      removeToken()
      deleteUserCache() // 删除用户缓存
      this.resetState()
    },
    resetState() {
      this.permissions = new Set<string>()
      this.roles = []
      this.isSetUser = false
      this.user = {
        id: 0,
        avatar: '',
        nickname: '',
        deptId: 0
      }
    }
  }
})

export const useUserStoreWithOut = () => {
  return useUserStore(store)
}
