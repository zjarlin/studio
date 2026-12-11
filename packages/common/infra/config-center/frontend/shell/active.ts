import { DEFAULT_LOGIN_CONFIGURATION } from '../app-config/login.mjs'
import type { AppConfigLike } from '../../shared/settings.ts'

export const DEFAULT_APP_CONFIG: AppConfigLike = Object.freeze({
    appId: 'application',
    title: '',
    logo: '/logo.svg',
    themeColor: '#409eff',
    locale: 'zh-CN',
    basePath: '/',
    apiBase: '/admin-api',
    dataMode: 'api',
    login: { ...DEFAULT_LOGIN_CONFIGURATION },
    showTagsView: true,
    showFooter: false,
    footer: ''
})

/** 浏览器壳与独立预览各自发布其启动配置；消费者在调用时读同一活绑定。 */
export let appConfig: AppConfigLike = { ...DEFAULT_APP_CONFIG }
export function publishAppConfig(config: AppConfigLike): void {
    appConfig = config
}
