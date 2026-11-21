import type { Plugin } from '@deepseek-ai/cordis'
import { accountState } from '@ui-kit/features/account/profileAccount'
import { configureHostUser } from '@ui-kit/host/user'

export default {
  name: 'system-user/profile-port',
  apply(ctx) {
    const useUserStore = () => ({
      get user() {
        const profile = accountState.profile
        return {
          id: profile?.id ?? 0,
          username: profile?.username ?? '',
          nickname: profile?.nickname ?? '',
          avatar: profile?.avatar ?? '',
          deptId: profile?.dept?.id ?? 0
        }
      },
      setUserNicknameAction(nickname: string) {
        if (accountState.profile) accountState.profile.nickname = nickname
      },
      setUserAvatarAction(avatar: string) {
        if (accountState.profile) accountState.profile.avatar = avatar
      }
    })
    ctx.effect(() => configureHostUser({ useUserStore }))
  }
} satisfies Plugin
