import type { SymbolDefinition, SymbolState } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { DrawingDecoration } from './decoration.d.mts'
import type { DrawingEventBinding } from './events.mjs'
import type { ShapeInput } from './input.mjs'
import type { VisibleWhen } from './runtime-state.d.mts'
/** 接口取值：调用接口资产，再取出一段数据给图元用。 */
export interface DrawingApiBinding {
    code: string
    /**
     * 响应 JSON 的字段路径，例如 data.trend[0].value；只做点号与下标访问。
     * 与 `script` 二选一，至少给一个。
     */
    path?: string
    /**
     * 取值脚本：需要遍历/求和/拼字符串时写一段 VB 风格脚本，
     * 运行在沙箱解释器里（无 DOM、无网络、无定时器），产出变量供模板/HTML 引用。
     * 与 `path` 二选一；两者都给时脚本优先。
     */
    script?: string
    maxAgeMillis: number
}
export interface DrawingBinding {
    source?: import('../project-assets/data-binding.mjs').DataSource
    openOnClick?: boolean
    variableId?: string
    deviceId?: string
    key?: string
    /** 与前三种互斥：图元的唯一数据来源是接口资产。 */
    api?: DrawingApiBinding
    unit: string
    decimals: number
    maxAgeMillis: number
    runningValue: string
    alarmValue: string
}
export interface DrawingNode {
    id: string
    symbol: string
    /** 完整定义快照；旧文档省略时仍按目录解析。 */
    symbolSnapshot?: SymbolDefinition
    x: number
    y: number
    scale: number
    rotation: number
    label: string
    state: SymbolState
    config?: Record<string, unknown>
    eventBindings?: DrawingEventBinding[]
    binding?: DrawingBinding
    /** 几何动画：按位号值线性映射到缩放/旋转/位移，和基本形状共用同一套协议。 */
    animations?: ShapeAnimations
    animationOrigin?: ShapeAnimationOrigin
    /** 运行态几何结果，不进入图纸文档。 */
    runtimeScaleX?: number
    runtimeScaleY?: number
    runtimeOrigin?: ShapeAnimationOrigin
    /**
     * 运行态由位号量程算出的填充比例（0..1），只读视图消费；
     * 设计态文档不写该字段，保存时也不会带上。
     */
    fillFraction?: number
    /**
     * 运行态读数：模板图元可直接用 {{ value }} / {{ quality }}；图表图元用整段数组/对象。
     * 设计态文档不保存。
     */
    value?: number | string | boolean | unknown[] | Record<string, unknown>
    quality?: string
    /**
     * 接口取值脚本产出的派生变量。运行态由宿主按节点算好后注入，
     * 模板/HTML 图元用 {{ 变量名 }} 引用；设计态文档不保存。
     */
    variables?: Record<string, unknown>
    /** 显示条件：由画面运行态状态表驱动，设计态文档保存但只影响渲染。 */
    visibleWhen?: VisibleWhen
    /** 设计态隐藏：只影响编辑与运行时的绘制，不从文档移除，随时可恢复。 */
    hidden?: boolean
    /** 装饰层：背景 / 边框 / 阴影 / 整体透明度，与图元类型无关。 */
    decoration?: DrawingDecoration
    /** 运行期计算出的隐藏标记：只读视图消费，不写回文档。 */
    runtimeHidden?: boolean
}
export interface DrawingEndpoint {
    node: string
    port: string
}
export interface DrawingConnection {
    kind?: 'data'
    id: string
    from: DrawingEndpoint
    to: DrawingEndpoint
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
    /** 显示条件：由画面运行态状态表驱动。 */
    visibleWhen?: VisibleWhen
    /** 设计态隐藏：只影响绘制，不从文档移除。 */
    hidden?: boolean
    /** 装饰层：背景 / 边框 / 阴影 / 整体透明度。 */
    decoration?: DrawingDecoration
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
}
export interface DrawingScene {
    version: 1
    width: number
    height: number
    /**
     * 画面底色（`#rrggbb`）。不写 = 跟随主题的画布底色。
     * 是图纸属性而不是一个铺满全屏的矩形：矩形会被选中/拖拽/删除并计入对象数。
     */
    background?: string
    /**
     * 底图（`data:image/...;base64,...`）。CAD 整图这类十万级实体的图纸不能逐个变成
     * 可编辑对象（场景上限 500），按底图铺在画面最下层：不参与选择/拖拽/对象计数，
     * 只负责显示；需要绑定的设备仍由用户在图元库里另行摆放。
     */
    backgroundImage?: string
    nodes: DrawingNode[]
    shapes?: DrawingShape[]
    connections: DrawingConnection[]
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
    | { op: 'resize'; width: number; height: number }
    | { op: 'remove'; id: string }
    | { op: 'connect'; kind?: 'data'; id: string; from: DrawingEndpoint; to: DrawingEndpoint }
    | { op: 'disconnect'; ids: string[] }
export class DrawingError extends Error {
    code: string
    constructor(code: string)
}
export function emptyScene(): DrawingScene
/** 校验画面底色：undefined 表示跟随主题，其余必须是六位十六进制。 */
export function sceneBackground(value: unknown): string | undefined
/** 底图 data URL 的字符上限（16 MiB；画面资产另有 4 MiB 硬限）。 */
export const MAX_BACKGROUND_IMAGE_CHARS: number
/** 校验底图：只接受 data:image/{svg+xml|png|jpeg|webp};base64,…。 */
export function sceneBackgroundImage(value: unknown): string | undefined
/** 接口取值脚本长度上限，与 JVM 校验一致。 */
export const API_SCRIPT_MAX: number
export function validateApiBinding(value: unknown): DrawingApiBinding | undefined
export function validateBinding(value: unknown): DrawingBinding | undefined
export function validateAppearanceRules(value: unknown): AppearanceRule[]
export function validateShapeAnimations(value: unknown): ShapeAnimations | undefined
export function validateAnimationOrigin(value: unknown): ShapeAnimationOrigin | undefined
export function validateShapeOutput(
    value: unknown,
    fontSize?: number
): Required<ShapeOutput> | undefined
export { validateShapeInput } from './input.mjs'
export function nodeSymbol(node: Pick<DrawingNode, 'symbol' | 'symbolSnapshot'>, catalog?: SymbolDefinition[]): SymbolDefinition
export function validateScene(value: unknown, catalog?: SymbolDefinition[], options?: { local?: boolean }): DrawingScene
export function applyDrawingCommands(
    scene: DrawingScene,
    commands: unknown,
    catalog?: SymbolDefinition[]
): DrawingScene
export function portPosition(
    scene: DrawingScene,
    endpoint: DrawingEndpoint,
    catalog?: SymbolDefinition[],
    kind?: 'data'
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
    catalog?: SymbolDefinition[],
    config?: Record<string, unknown>,
    decoration?: DrawingDecoration
): string
export function exportSymbolSvg(
    code: string,
    state?: SymbolState,
    catalog?: SymbolDefinition[]
): string
export function exportSceneSvg(
    scene: DrawingScene,
    catalog?: SymbolDefinition[],
    options?: { local?: boolean }
): string
export function galleryScene(
    label: (code: string) => string,
    catalog?: SymbolDefinition[]
): DrawingScene
export function treatmentExample(label: (id: string) => string, catalog?: SymbolDefinition[]): DrawingScene
