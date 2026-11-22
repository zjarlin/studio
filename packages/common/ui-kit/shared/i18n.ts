import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_I18N: Token<HostI18nPort> = Symbol.for('host:i18n')

export interface HostI18nPort {
  /** 翻译一个扁平键。 */
  translate(key: string): string
  /** 宿主当前语言（如 `zh-CN` / `en-US`）。 */
  locale(): string
  /**
   * 合并一批功能包自带的词条（扁平键）。
   *
   * 写在契约里而不是让宿主「顺便多实现一个方法」：功能包在装载时就调它
   * （`iot-assembly` 把物模型 / 装配 / 采集三套文案并进宿主词表），
   * 这个能力缺了，装入该包会在 apply 阶段直接抛错。可选的端口方法会让调用方
   * 每次都要写 `?.` 或做存在性判断，而宿主实现从来都有 —— 那是假的灵活性。
   *
   * 宿主实现见 `ui/src/cordis-plugins/vue.ts`（`mergeLocaleMessage` + 词表合并）。
   */
  registerMessages(messages: Record<string, string>): void
}
