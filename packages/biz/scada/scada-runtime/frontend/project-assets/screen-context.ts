import type { Token } from '@zjarlin/cordis-ext/resolver'

/** 当前嵌套分支的画面 id 链（含当前画面），用于阻止子画面循环引用。 */
export const SCREEN_ANCESTORS: Token<() => string[]> = Symbol.for('zjarlin.scada.screen-ancestors')
