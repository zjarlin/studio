// 画布内核公开入口：只导出内核能力与插件契约，不导出任何业务域实现。
export { default as CanvasSurface } from './core/CanvasSurface.vue'
export {
  SYMBOL_CATEGORIES,
  SYMBOL_STATES,
  findSymbol,
  symbolPalette
} from './catalog/catalog.mjs'
export { layoutDag } from './layout/dag-layout.mjs'
export { toCanvasEvent, CANVAS_EVENT_TYPES, NATIVE_EVENT_TYPES } from './events/event-map.mjs'
export {
  registerPlugins,
  acquirePlugins,
  subscribeRegistry,
  unregisterPlugin,
  resolveSymbol,
  resolveEvents,
  resolveProperties,
  resolveSlots,
  registeredSymbolCodes,
  clearRegistry
} from './plugin/registry.mjs'
export { normalizeSymbolConfig } from './plugin/config.mjs'
export { validateCanvasPlugin, validateSymbolPlugin } from './plugin/validate.mjs'
export { industrialSymbolsPlugin } from './plugin/industrial-symbols.mjs'

export {
  SymbolTemplateError,
  compileSymbolTemplate,
  renderSymbolParts,
  renderSymbolTemplate,
  symbolTemplateSvg,
  symbolTemplateVariables,
  symbolFromTemplate
} from './template/symbol-template.mjs'

export {
  SVG_SYMBOL_MAX_PARTS,
  SVG_SYMBOL_PROMPT,
  SvgSymbolError,
  mapColor,
  svgSymbolParts
} from './template/svg-symbol.mjs'

export {
  CHART_COLORS,
  CHART_KINDS,
  chartSymbolParts,
  chartSymbolSvg,
  normalizeChartSpec,
  normalizeSeries,
  normalizeCategories
} from './template/chart-symbol.mjs'

export { chartEchartsOption } from './template/chart-echarts.mjs'

export { default as ComponentLayer } from './core/ComponentLayer.vue'
export type { CanvasEventPayload, CanvasSurfaceHandle, ComponentNode } from './core/types.ts'
export type { CanvasPlugin, SymbolPlugin, SymbolRenderContext, PropertyContribution, EventContribution, EventPayload } from './plugin/types.d.mts'
