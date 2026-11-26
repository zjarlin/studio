import type { CockpitSelection } from './contracts.ts'

/** 解析所需的呈现器形状；组件对象不参与判定。 */
export interface CockpitCanvasLike {
  readonly id: string
  readonly defaultSelection?: CockpitSelection
}

export interface CockpitView<T extends CockpitCanvasLike = CockpitCanvasLike> {
  readonly status: 'canvas' | 'fallback' | 'empty'
  readonly contribution?: T
  readonly selection?: CockpitSelection
  /** 偏好指向、但本次运行期没有装上的呈现器标识。 */
  readonly missingKind?: string
}

/** 固定画面：页面自己知道要画哪一份（已发布页、预览、截图夹具）。 */
export interface CockpitForcedView {
  readonly code: string
  /** 指定呈现器；省略时沿用偏好里的呈现器。 */
  readonly renderer?: string
  readonly title?: string
}

/**
 * 泛型参数让调用方拿到**完整**的呈现器类型：判据只需要 `id` / `defaultSelection`，
 * 而面板随后还要读 `component`。在这里擦成基形状，调用方就得自己断言。
 */
export declare function resolveCockpitView<T extends CockpitCanvasLike>(
  contributions: readonly T[],
  config: { readonly kind?: string; readonly code?: string; readonly title?: string } | undefined,
  forced?: CockpitForcedView
): CockpitView<T>
