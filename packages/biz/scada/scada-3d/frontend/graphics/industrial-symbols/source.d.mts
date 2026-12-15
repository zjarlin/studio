import type { IndustrialSymbol, Vector } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'

export const STARTER_SOURCE: string
export function compileIndustrialSource(source: string, size: Vector, running?: boolean): Pick<IndustrialSymbol, 'source' | 'ports' | 'visual'>
