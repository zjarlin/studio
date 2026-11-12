/** 装饰背景：贴在图元下方的一块圆角矩形。 */
export interface DecorationBackground {
  /** `none` 表示只保留圆角与内边距的透明衬底。 */
  color: string
  radius: number
  padding: number
}

/** 装饰边框：与背景共用内边距，虚线间隔为 0 时是实线。 */
export interface DecorationBorder {
  color: string
  width: number
  radius: number
  dash: number
}

/** 装饰阴影：color 为六位十六进制，alpha 单独给，避免把透明度写进颜色串。 */
export interface DecorationShadow {
  color: string
  blur: number
  x: number
  y: number
  alpha: number
}

/** 图元装饰配置：任意图元都能挂，不读读数，也不参与动画映射。 */
export interface DrawingDecoration {
  /** false 表示「装饰可见性」关闭，画布只画图元本体。 */
  enabled?: boolean
  opacity?: number
  /** 图元强调色 / 基本形状填充色覆盖；移除后恢复原色。 */
  color?: string
  background?: DecorationBackground
  border?: DecorationBorder
  shadow?: DecorationShadow
}

/** 装饰数值范围：属性面板与服务端校验共用同一份上下限。 */
export declare const DECORATION_LIMITS: Record<string, [number, number]>
export declare function normalizeDecoration(value: unknown): DrawingDecoration | undefined

/** 装饰求值结果：矩形为 null 表示只有整体透明度可应用。 */
export declare function decorationBox(
  decoration: DrawingDecoration | undefined,
  width: number,
  height: number
): {
  opacity: number
  rect: {
    x: number
    y: number
    width: number
    height: number
    fill?: string
    stroke?: string
    strokeWidth: number
    cornerRadius: number
    dashPattern?: number[]
    shadow?: { color: string; blur: number; x: number; y: number; box: boolean }
  } | null
}

/** 装饰矩形 → SVG 片段；opacity 为 1 时调用方不必输出 opacity 属性。 */
export declare function decorationSvg(
  decoration: DrawingDecoration | undefined,
  width: number,
  height: number
): { opacity: number; markup: string }

export declare function decoratePalette(
  palette: Record<string, string>,
  decoration?: DrawingDecoration
): Record<string, string>
export declare function decoratedFill(shape: {
  fill: string
  decoration?: DrawingDecoration
}): string
