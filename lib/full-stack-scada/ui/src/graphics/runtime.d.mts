import type {
  DrawingNode,
  DrawingScene,
  AppearanceRule,
  ShapeAnimations,
  ShapeOutput,
  ShapeOutputMode,
  ShapeTextAlignment
} from './scene.mjs'
import type { SymbolState } from './catalog.mjs'
import type { VariableReading } from '../runtime/assets.mjs'
export interface DrawingObservation {
  sampledAt: string
  sample: {
    key: string
    value: unknown
    quality: string
    sourceTimeMillis?: number
  }
}
export interface DrawingReading {
  state: SymbolState
  status: 'unbound' | 'missing' | 'bad' | 'stale' | 'good'
  value?: unknown
  text?: string
  textAlignment?: ShapeTextAlignment
  /** 运行期排版后的字号：仅在开启自动缩放且真的缩小时小于设计字号。 */
  textFontSize?: number
  /** 排版后仍有内容被裁掉，宿主可据此提示画面文字过长。 */
  textTruncated?: boolean
  /** 值类型与位号实际类型不符时的期望类型（auto/numeric/discrete/string）。 */
  outputMismatch?: ShapeOutputMode
  quality?: string
  sampledAt?: number
  appearance?: { fill?: string; stroke?: string; hidden?: boolean }
  animation?: {
    scale?: number
    scaleX?: number
    scaleY?: number
    rotation?: number
    x?: number
    y?: number
  }
  // 位号量程驱动的填充比例（0..1）与所用量程；无量程或非数值读数时不出现。
  fillFraction?: number
  rangeMin?: number
  rangeMax?: number
  // 位号报警优先于画面上的 alarmValue：绑定项目变量时以位号定义为准。
  alarm?: string
  alarmLevel?: string | null
  alarmLimit?: number | null
}
export function boundRuntimePoints(
  scene: DrawingScene,
  readings: Record<string, DrawingReading> | undefined
): DrawingNode[]

export function drawingReadings(
  scene: DrawingScene,
  observations: Record<string, DrawingObservation[]>,
  now?: number,
  variables?: VariableReading[]
): Record<string, DrawingReading>
export function formatShapeOutput(
  value: unknown,
  output?: ShapeOutput,
  legacyDecimals?: number
): { text: string; alignment: ShapeTextAlignment; appendUnit: boolean; mismatch: boolean }
export function evaluateShapeAnimations(
  value: unknown,
  animations?: ShapeAnimations
):
  | {
      scale?: number
      scaleX?: number
      scaleY?: number
      rotation?: number
      x?: number
      y?: number
    }
  | undefined
export function evaluateAppearance(
  value: unknown,
  rules?: AppearanceRule[]
): { fill?: string; stroke?: string; hidden?: boolean } | undefined

export function fillFraction(
  value: unknown,
  rangeMin?: number | null,
  rangeMax?: number | null
): number | null

export function mergeEngineering(
  readings: VariableReading[] | undefined,
  assets: readonly { id: string; kind: string; content: Record<string, unknown> }[] | undefined
): VariableReading[]
