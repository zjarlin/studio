import type { CanvasPlugin } from './types.d.mts'
import type { SymbolDefinition } from '../catalog/catalog.mjs'

/**
 * 把图元定义包成工业图元插件（属性 / 事件贡献在代码里，几何在数据库里）。
 * 空数组返回 `undefined`：注册表要求插件至少有一个图元。
 */
export function industrialSymbolsPlugin(symbols: SymbolDefinition[]): CanvasPlugin | undefined
