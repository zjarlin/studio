export interface RuntimePageNodeInput {
  id?: string
  symbol?: string
  x?: number
  y?: number
  scale?: number
}

export interface RuntimePageNaturalSize {
  width: number
  height: number
}

export interface RuntimePageViewport {
  x: number
  y: number
  scale: number
}

/**
 * 直接交给 `:style` 的对象。
 *
 * 必须带 `--${string}` 索引签名：Vue 的 `StyleValue` 只认 `CSSProperties`，
 * 后者有这条索引签名用来放宽 CSS 自定义属性；少了它在模板里绑 `:style` 会报
 * 「not assignable to StyleValue」，而对象本身完全合法。
 */
export interface RuntimePageStyle {
  left: string
  top: string
  width: string
  height: string
  transform: string
  [custom: `--${string}`]: string
}

export function isRuntimePageNode(
  node: RuntimePageNodeInput | undefined,
  pageCodes: ReadonlySet<string> | undefined,
  compositionParents: ReadonlyMap<string, string> | undefined
): boolean

export function runtimePageStyle(
  node: RuntimePageNodeInput | undefined,
  natural: RuntimePageNaturalSize | undefined,
  viewport: RuntimePageViewport | undefined
): RuntimePageStyle

export function shouldSkipCanvasParts(
  editing: boolean,
  symbol: unknown,
  pageCodes: ReadonlySet<string> | undefined,
  mounted?: boolean
): boolean
