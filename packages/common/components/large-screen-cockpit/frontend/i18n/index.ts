import { t as shellTranslate } from '@zjarlin/i18n/messages'
import { messages } from './messages.ts'

/**
 * 本包的翻译函数：先查包内词条，再回落到共享壳的词条表。
 *
 * 不经过宿主 i18n 端口，是为了让独立预览、截图夹具与 `node --test` 也能解析；
 * 宿主装了 vue-i18n 时，`@zjarlin/i18n` 的端口只影响它自己的表，不影响这里。
 */
export const t = (key: string): string => messages[key] ?? shellTranslate(key)

/** 词条表本体：宿主/下游包要合并进自己的表时用它，不通过 `t` 反查。 */
export { messages }
