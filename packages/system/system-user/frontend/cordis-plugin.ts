import type { Plugin } from '@deepseek-ai/cordis'
import { HOST_USER, type HostUserPort } from '../shared/index.ts'
import { accountState } from '@ui-kit/features/account/profileAccount'

declare module '@deepseek-ai/cordis' {
  interface Context {
    'host:user': { readonly value: HostUserPort }
  }
}

export default {
  name: 'system-user/profile-port',
  inject: ['di'],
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
    ctx.di.bindInstance(HOST_USER, { useUserStore })
  }
} satisfies Plugin
