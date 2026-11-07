import { getCurrentInstance } from 'vue'

interface I18nLike {
  t: (key: string) => string
  te?: (key: string) => boolean
}

/**
 * 取宿主安装的 i18n 实例。
 *
 * ui-kit 不 import 任何宿主模块：宿主装了 vue-i18n 就复用它的全局词条，
 * 没装或缺少词条时退回组件自带的中文兜底文案。
 */
const resolveI18n = (): I18nLike | undefined => {
  const i18n = getCurrentInstance()?.appContext.config.globalProperties.$i18n as
    | Partial<I18nLike>
    | undefined
  return typeof i18n?.t === 'function' ? (i18n as I18nLike) : undefined
}

/**
 * 创建带兜底文案的翻译函数，必须在组件 setup 内调用。
 */
export const createTranslator = () => {
  const i18n = resolveI18n()
  return (key: string, fallback: string): string => {
    if (!i18n) return fallback
    if (typeof i18n.te === 'function' && !i18n.te(key)) return fallback
    const text = i18n.t(key)
    return text && text !== key ? text : fallback
  }
}
