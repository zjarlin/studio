import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { PropertyContribution } from '@zjarlin/canvas-kernel/plugin/types'

export type IdentifierKind = Exclude<PropertyContribution['optionSource'], 'screens' | undefined>
export interface IdentifierOption { value: string; label: string }

/** 画布标识建议的装载函数；由画布根组件通过 `bindScopedService` 提供给子树。 */
export type IdentifierLoader = (kind: IdentifierKind, source: string, nodeId: string) => Promise<IdentifierOption[]>

/**
 * 标识建议端口。
 *
 * 用 `Symbol.for` 而不是模块私有的 `Symbol()`：同一个包可能被宿主与独立预览
 * 各加载一次，两份模块实例必须落到同一个容器键上。
 */
export const identifierOptions: Token<IdentifierLoader> = Symbol.for('zjarlin.scada.identifier-options')
