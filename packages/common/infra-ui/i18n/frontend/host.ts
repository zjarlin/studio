import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_I18N, type HostI18nPort } from '../shared/index.ts'

/**
 * 宿主 i18n 端口（页面侧门面）。
 *
 * 页面包不 import 应用壳的词条表：宿主把翻译函数绑定到 `HOST_I18N`。
 * 未注入时 `t(key)` 原样返回 key、`createTranslator()` 返回内置兜底文案，
 * 这样组件在独立预览、截图夹具与 `node --test` 里都不会崩。
 *
 * 三条读法都走同一个解析器（`@zjarlin/cordis-ext/resolver`），所以绑定/卸载之后
 * 模块级 live binding 自动跟上，不需要 `configureI18n()` 这类第二套 setter。
 */
export type { HostI18nPort } from '../shared/index.ts'

const fallbackPort: HostI18nPort = {
  translate: (key: string) => key,
  locale: () => 'zh-CN',
  // 没有宿主词表可合并：独立预览 / 单元测试里词条就是键名本身。
  registerMessages: () => {}
}

const current = (): HostI18nPort => getServiceOptional(HOST_I18N) ?? fallbackPort

/** 宿主当前语言；未注入时按中文。 */
export let getLocale = (): string => current().locale()

let translate = (key: string): string => current().translate(key)

onResolverChange(() => {
  const port = current()
  getLocale = () => port.locale()
  translate = (key) => port.translate(key)
})

export const t = (key: string): string => translate(key)

/**
 * 带兜底文案的翻译函数：宿主词条优先，缺失时用组件自带文案。
 * 必须在组件 setup 内调用（需要宿主已安装 vue-i18n）。
 */
export const createTranslator = (): ((key: string, fallback: string) => string) => {
  return (key: string, fallback: string): string => {
    const text = translate(key)
    return text && text !== key ? text : fallback
  }
}

const getKey = (namespace: string | undefined, key: string): string => {
  if (!namespace) return key
  if (key.startsWith(namespace)) return key
  return `${namespace}.${key}`
}

/**
 * 与宿主 `@/hooks/web/useI18n` 同形的 hook：`const { t } = useI18n()`。
 * 词条仍由 `HOST_I18N` 绑定提供，包内不接触 vue-i18n 实例。
 */
export const useI18n = (namespace?: string): { t: (key: string) => string } => ({
  t: (key: string) => translate(getKey(namespace, key))
})
