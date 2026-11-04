import type { SymbolDefinition, SymbolState } from './catalog.mjs'
import type { DrawingEventBinding } from './events.mjs'
import type { ShapeInput } from './input.mjs'
export interface DrawingBinding {
  variableId?: string
  deviceId?: string
  key?: string
  unit: string
  decimals: number
  maxAgeMillis: number
  runningValue: string
  alarmValue: string
}
export interface DrawingCanvasSettings {
  background?: string
  grid?: number
  showGrid?: boolean
}
export interface DrawingNode {
  id: string
  symbol: string
  x: number
  y: number
  scale: number
  rotation: number
  label: string
  state: SymbolState
  config?: Record<string, unknown>
  eventBindings?: DrawingEventBinding[]
  binding?: DrawingBinding
  /**
   * 运行态由位号量程算出的填充比例（0..1），只读视图消费；
   * 设计态文档不写该字段，保存时也不会带上。
   */
  fillFraction?: number
  /** 实例尺寸覆盖；缺省使用图元定义的 128 × 128 本地坐标。 */
  width?: number
  height?: number
  locked?: boolean
  visible?: boolean
  /** 同组图元一起选中/移动；只影响宿主交互，不参与渲染。 */
  groupId?: string | null
  /** 画面层叠顺序；缺省按数组顺序。 */
  zIndex?: number
}
export interface DrawingEndpoint {
  node: string
  port: string
}
export interface DrawingConnection {
  id: string
  from: DrawingEndpoint
  to: DrawingEndpoint
  /** 连线样式；缺省使用画布主题强调色。 */
  color?: string
  width?: number
  dashed?: boolean
  arrow?: boolean
  routing?: 'auto' | 'straight' | 'orthogonal' | 'rounded'
  label?: string | null
  zIndex?: number
}
export type ShapeKind =
  | 'rectangle'
  | 'roundedRectangle'
  | 'ellipse'
  | 'sector'
  | 'line'
  | 'polyline'
  | 'polygon'
  | 'bezier'
  | 'text'
export const SHAPE_KINDS: ShapeKind[]
export type AppearanceOperator = 'lt' | 'lte' | 'eq' | 'gte' | 'gt' | 'between'
export const APPEARANCE_OPERATORS: AppearanceOperator[]
export type ShapeAnimationTarget = 'scale' | 'rotation' | 'x' | 'y'
export interface LinearShapeAnimation {
  inputMin: number
  inputMax: number
  outputMin: number
  outputMax: number
  axis?: 'both' | 'x' | 'y'
}
export type ShapeAnimations = Partial<Record<ShapeAnimationTarget, LinearShapeAnimation>>
export type ShapeOutputMode = 'auto' | 'numeric' | 'discrete' | 'string'
export type ShapeTextAlignment = 'left' | 'center' | 'right'
export type ShapeNumberFormat = 'decimal' | 'scientific' | 'hex' | 'octal' | 'binary'
export type ShapeTextOverflow = 'show' | 'hide' | 'ellipsis'
export type ShapeTextWrap = 'none' | 'normal' | 'break'
export interface ShapeOutput {
  mode?: ShapeOutputMode
  alignment?: ShapeTextAlignment
  decimals?: number
  integerDigits?: number
  numberFormat?: ShapeNumberFormat
  trueText?: string
  falseText?: string
  /** 超出图元框时的处理：不裁剪、裁剪、加省略号。 */
  overflow?: ShapeTextOverflow
  /** 换行策略：不换行、按词换行、任意字符换行。 */
  wrap?: ShapeTextWrap
  /** 运行期在 [minFontSize, 字号] 内自动缩小字号以放下全部文字。 */
  autoFit?: boolean
  minFontSize?: number
}
export interface ShapeAnimationOrigin {
  x: number
  y: number
}
export interface AppearanceRule {
  operator: AppearanceOperator
  value: number
  value2?: number
  fill?: string
  stroke?: string
  hidden?: boolean
}
export interface DrawingPoint {
  x: number
  y: number
}
export interface DrawingShape {
  eventBindings?: DrawingEventBinding[]
  binding?: DrawingBinding
  appearanceRules?: AppearanceRule[]
  animations?: ShapeAnimations
  animationOrigin?: ShapeAnimationOrigin
  output?: ShapeOutput
  /** 运行态点击图形时的受控值输入；真实写入目标取自 binding。 */
  input?: ShapeInput
  /** 运行态规则求值结果，不进入图纸文档。 */
  runtimeHidden?: boolean
  /** 运行态文本排版字号，不进入图纸文档。 */
  runtimeFontSize?: number
  /** 运行态几何结果，不进入图纸文档。 */
  runtimeScaleX?: number
  runtimeScaleY?: number
  runtimeOrigin?: ShapeAnimationOrigin
  runtimeTextAlignment?: ShapeTextAlignment
  id: string
  kind: ShapeKind
  x: number
  y: number
  width: number
  height: number
  scale: number
  rotation: number
  fill: string
  stroke: string
  strokeWidth: number
  text: string
  fontSize: number
  points?: DrawingPoint[]
  startAngle?: number
  endAngle?: number
  locked?: boolean
  visible?: boolean
  groupId?: string | null
  zIndex?: number
}
export interface DrawingScene {
  version: 1
  width: number
  height: number
  nodes: DrawingNode[]
  shapes?: DrawingShape[]
  connections: DrawingConnection[]
  /** 画布底色/栅格；缺省由宿主主题决定。 */
  canvas?: DrawingCanvasSettings
}
export type DrawingCommand =
  | {
      op: 'addShape'
      shape: Pick<DrawingShape, 'id' | 'kind' | 'x' | 'y'> & Partial<DrawingShape>
    }
  | {
      op: 'updateShape'
      id: string
      patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>
    }
  | {
      op: 'add'
      node: Pick<DrawingNode, 'id' | 'symbol' | 'x' | 'y'> & Partial<DrawingNode>
    }
  | {
      op: 'update'
      id: string
      patch: Partial<Omit<DrawingNode, 'id' | 'symbol'>>
    }
  | { op: 'remove'; id: string }
  | {
      op: 'connect'
      id: string
      from: DrawingEndpoint
      to: DrawingEndpoint
      color?: string
      width?: number
      dashed?: boolean
      arrow?: boolean
      routing?: 'auto' | 'straight' | 'orthogonal' | 'rounded'
      label?: string | null
      zIndex?: number
    }
export class DrawingError extends Error {
  code: string
  constructor(code: string)
}
export function emptyScene(): DrawingScene
export function validateBinding(value: unknown): DrawingBinding | undefined
export function validateAppearanceRules(value: unknown): AppearanceRule[]
export function validateShapeAnimations(value: unknown): ShapeAnimations | undefined
export function validateAnimationOrigin(value: unknown): ShapeAnimationOrigin | undefined
export function validateShapeOutput(
  value: unknown,
  fontSize?: number
): Required<ShapeOutput> | undefined
export { validateShapeInput } from './input.mjs'
export function validateScene(value: unknown, catalog?: SymbolDefinition[]): DrawingScene
export function applyDrawingCommands(
  scene: DrawingScene,
  commands: unknown,
  catalog?: SymbolDefinition[]
): DrawingScene
export function portPosition(
  scene: DrawingScene,
  endpoint: DrawingEndpoint,
  catalog?: SymbolDefinition[]
): { x: number; y: number }
export function shapePath(shape: DrawingShape): string
export function connectionPath(
  scene: DrawingScene,
  line: DrawingConnection,
  catalog?: SymbolDefinition[]
): string
export function symbolSvgParts(
  code: string,
  state?: SymbolState,
  id?: string,
  catalog?: SymbolDefinition[]
): string
export function exportSymbolSvg(
  code: string,
  state?: SymbolState,
  catalog?: SymbolDefinition[]
): string
export function exportSceneSvg(scene: DrawingScene, catalog?: SymbolDefinition[]): string
export function galleryScene(
  label: (code: string) => string,
  catalog?: SymbolDefinition[]
): DrawingScene
export function treatmentExample(label: (id: string) => string): DrawingScene
