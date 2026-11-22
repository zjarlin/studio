import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_I18N: Token<HostI18nPort> = Symbol.for('host:i18n')

export interface HostI18nPort {
  /** 翻译一个扁平键。 */
  translate(key: string): string
  /** 宿主当前语言（如 `zh-CN` / `en-US`）。 */
  locale(): string
}
