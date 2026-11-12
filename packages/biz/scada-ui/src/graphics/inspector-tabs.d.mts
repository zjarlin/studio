export type InspectorTab =
  | 'capabilities'
  | 'basic'
  | 'geometry'
  | 'color'
  | 'decoration'
  | 'motion'
  | 'interaction'
  | 'data'

export declare const INSPECTOR_TABS: readonly InspectorTab[]
export declare const DEFAULT_INSPECTOR_TAB: InspectorTab
/** 工具条「属性」传入的页签名：未知值回落到常规页。 */
export declare function normalizeInspectorTab(value?: string | null): InspectorTab
