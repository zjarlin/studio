import { SettingsPersistencePort } from '@studio/common/infra/config-center/shared'
import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_AUTH, type HostAuthPort } from '@zjarlin/system-auth/shared'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import { watch } from 'vue'

@Single(SettingsPersistencePort)
export class UserPreferences implements SettingsPersistencePort {
    constructor(
        @inject(HOST_AUTH) private readonly auth: HostAuthPort,
        @inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient
    ) { }

    cacheKey(): string {
        const userId = this.auth.getSessionState?.().userId
        return userId && this.auth.getAccessToken() ? `user-${userId}` : 'anonymous'
    }

    subscribeIdentity(listener: () => void): () => void {
        return watch(() => this.auth.sessionRevision.value, listener, { flush: 'post' })
    }

    async load(application: string): Promise<Record<string, unknown> | null> {
        if (this.cacheKey() === 'anonymous') return null
        return this.request.get<Record<string, unknown> | null>({
            url: '/system/user/preferences/get', params: { application }
        })
    }

    async save(value: Record<string, unknown>, identity: string, application: string): Promise<void> {
        if (identity === 'anonymous' || identity !== this.cacheKey()) return
        await this.request.put({
            url: '/system/user/preferences/update',
            data: { application, value }
        })
    }
}
