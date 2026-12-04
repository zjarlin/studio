import type { InjectionKey } from 'vue'
import type { PropertyContribution } from '@zjarlin/canvas-kernel/plugin/types'

export type IdentifierKind = Exclude<PropertyContribution['optionSource'], 'screens' | undefined>
export interface IdentifierOption { value: string; label: string }
export const identifierOptions: InjectionKey<(kind: IdentifierKind, source: string, nodeId: string) => Promise<IdentifierOption[]>> = Symbol('画布标识建议')
