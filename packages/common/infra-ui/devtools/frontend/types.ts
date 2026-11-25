/**
 * 宿主 vue-i18n 的最小形状：本包要能被任意宿主直接引用，不能依赖宿主的 i18n 类型包。
 * 只声明这里实际用到的两个方法，其余能力由调用方自行断言。
 */
export interface I18nLike {
  t: (key: string) => string
  te?: (key: string) => boolean
}
