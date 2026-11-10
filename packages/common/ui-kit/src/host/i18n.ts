/**
 * 宿主 i18n 端口。
 *
 * 页面包不再 import 应用壳的 `@/locales`：宿主把翻译函数注入进来。
 * 未注入时 `t(key)` 原样返回 key，`createTranslator()` 返回内置兜底文案，
 * 这样组件在独立预览或单元测试里也不会崩。
 */
type Translate = (key: string) => string

let translate: Translate = (key: string) => key

/**
 * 宿主当前语言（如 `zh-CN` / `en-US`）。
 *
 * 富文本编辑器需要在初始化时把语言交给 wangEditor；页面包不能读宿主的 locale store，
 * 所以由宿主注入一个只读取值函数，未注入时按中文。
 */
let readLocale: () => string = () => 'zh-CN'

export function configureHostLocale(read: () => string): void {
  readLocale = read
}

export const getLocale = (): string => readLocale() || 'zh-CN'

export function configureHostI18n(next: Translate): void {
  translate = next
}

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
 * 词条仍由 `configureHostI18n()` 注入，包内不接触 vue-i18n 实例。
 */
export const useI18n = (namespace?: string): { t: (key: string) => string } => ({
  t: (key: string) => translate(getKey(namespace, key))
})
