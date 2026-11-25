/**
 * 全局租户切换器的局部词条。
 *
 * 只承载本组件独有的文案。`TenantSelect` 用 `@zjarlin/i18n/host` 的 `createTranslator()`
 * 先查宿主注入的词条，查不到才回落到这里的兜底串（包内不 import vue-i18n，
 * 也不经 ui-kit 转发 —— 词条门面已独立成 `@zjarlin/i18n` 包）。
 */
export const tenantSelectMessages = {
  'zh-CN': {
    'tenant.current': '当前租户',
    'tenant.select': '切换租户',
    'tenant.loading': '正在加载租户列表',
    'tenant.empty': '没有可切换的租户',
    'tenant.error': '租户列表加载失败'
  },
  en: {
    'tenant.current': 'Current tenant',
    'tenant.select': 'Switch tenant',
    'tenant.loading': 'Loading tenants',
    'tenant.empty': 'No tenants available',
    'tenant.error': 'Failed to load tenants'
  }
}
