import { SYMBOL_STATES, findSymbol, symbolPalette, validateSymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import { normalizeSymbolConfig } from '@zjarlin/canvas-kernel/plugin/config'
import { normalizeDataSource } from '../project-assets/data-binding.mjs'
import { dataPorts, validateDataGraph } from './fbd/model.mjs'

// 图元定义存数据库（iot_scada_asset, kind='SYMBOL'），内核不内置任何几何：
// 各入口的 catalog 默认空数组，调用方必须注入宿主拿到的图元库；
// 漏注入时对「引用了图元的场景」报 unknownSymbol，而不是悄悄画出另一套图元。
import { htmlSymbolDataUrl } from '@zjarlin/canvas-kernel/template/html-symbol'
import { resolveSymbolHtml, resolveSymbolParts } from '@zjarlin/canvas-kernel/template/symbol-runtime'
import { decoratePalette, decoratedFill, decorationSvg, normalizeDecoration } from './decoration.mjs'
import { validateEventBindings } from './events.mjs'
import { validateShapeInput } from './input.mjs'
import { normalizeVisibleWhen } from './runtime-state.mjs'
import { TEXT_OVERFLOWS, TEXT_WRAPS } from './text-fit.mjs'

/** 场景核心不感知组合模型；组合模型或公共入口必须显式注入递归校验器。 */
let validateComposition

export function configureSceneCompositionValidator(validator) {
    if (typeof validator !== 'function') throw new TypeError('compositionValidatorRequired')
    validateComposition = validator
}

export class DrawingError extends Error {
    constructor(code) {
        super(code)
        this.code = code
    }
}

const copy = (value) => JSON.parse(JSON.stringify(value))
const fail = (condition, code) => {
    if (condition) {
        throw new DrawingError(code)
    }
}
const identifier = (value) =>
    typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(value)
const finite = (value, min, max) =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const color = (value) => typeof value === 'string' && /^(none|#[0-9a-fA-F]{6})$/.test(value)
const MAX_CONNECTIONS = 1000
export const APPEARANCE_OPERATORS = ['lt', 'lte', 'eq', 'gte', 'gt', 'between']
const ANIMATION_TARGETS = {
    scale: [0.05, 8],
    rotation: [-360, 360],
    x: [-8192, 8192],
    y: [-8192, 8192]
}

// 图元组的可视包围盒：标签在 x=-16..144、y=132..145，命中区高度为 symbol.height+26。
// 编辑态与数据层共用这组边界，图元只能落在页面内，页面外不再出现“无网格的图元”。
const NODE_BOX_MIN_X = -16
const NODE_BOX_RIGHT = 144
const NODE_BOX_LABEL_BOTTOM = 145

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

function clampNodePosition(node, symbol, width, height) {
    const scale = node.scale ?? 1
    // 右/下边界取「图元自身可视盒」与「标签包围盒」的较大者：小图标仍要给右下角的
    // 名称标签留位置，而整页级图元（例如 1024×640 的多文件源码包）比 144px 的标签框
    // 宽得多，再拿 144 当右边界就会把 x 锁在 112.5 一类的位置上，永远铺不满画布。
    const maxX = Math.max(symbol.width * scale, NODE_BOX_RIGHT * scale)
    const maxY = Math.max((symbol.height + 26) * scale, NODE_BOX_LABEL_BOTTOM * scale)
    const minX = -NODE_BOX_MIN_X * scale
    // 图元比画布还宽时两个约束互相矛盾（左留白 16px 与「右边界不出画布」不可同时满足），
    // 此时以「左边界贴齐」为准；`fillCanvas` 的铺满也正是这种情形。
    const boundX = Math.max(0, width - maxX)
    return {
        ...node,
        x: clamp(node.x, Math.min(minX, boundX), boundX),
        y: clamp(node.y, 0, Math.max(0, height - maxY))
    }
}

function clampShapePosition(shape, width, height) {
    const visualWidth = shape.width * shape.scale
    const visualHeight = shape.height * shape.scale
    return {
        ...shape,
        x: clamp(shape.x, 0, Math.max(0, width - visualWidth)),
        y: clamp(shape.y, 0, Math.max(0, height - visualHeight))
    }
}

export function emptyScene() {
    return {
        version: 1,
        width: 1440,
        height: 900,
        nodes: [],
        connections: [],
        shapes: []
    }
}

/**
 * 画面背景：图纸级的底色，不是图元装饰。
 *
 * 两种形态，与基本形状的 `fill` 共用同一套取值词汇：
 * - 不写（`undefined`）= 跟随主题的画布底色（`canvas-theme` 的 `canvasBg`）。
 *   这是既有画面的行为，不能因为新增这个字段就把它们改成白底。
 * - 写 `'#rrggbb'` = 这张画面对自己的底色负责；运行态、缩略图、SVG 导出一致。
 *
 * 为什么不是「一个铺满全屏的矩形形状」：那会被 `clampShapePosition` 夹进画面、
 * 被选中/拖拽/删除，还会进对象计数与销毁栈。背景是画面的属性，不是内容。
 */
const SCENE_BACKGROUND = /^#[0-9a-fA-F]{6}$/

export function sceneBackground(value) {
    if (value === undefined) return undefined
    if (typeof value !== 'string' || !SCENE_BACKGROUND.test(value)) {
        throw new DrawingError('invalidBackground')
    }
    return value.toLowerCase()
}

/**
 * 画面底图：CAD 转出来的整图 SVG（或位图）以 data URL 形式铺在画布最下层。
 *
 * 只接受 `data:image/{svg+xml|png|jpeg|webp};base64,`：
 * - 拒绝外链 —— 底图会随画面一起入库，外链在离线现场会变成空白；
 * - 拒绝 `jpeg` 之外的 `jpg` 拼写差异由 MIME 统一；
 * - 上限 16 MiB 字符串（约 12 MiB 原始字节）。一张十万元素的 CAD 图渲成 SVG
 *   通常 1–6 MiB，再大的图应该先在 CAD 里裁剪，而不是把库撑爆。
 */
const SCENE_BACKGROUND_IMAGE = /^data:image\/(?:svg\+xml|png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/
export const MAX_BACKGROUND_IMAGE_CHARS = 16 * 1024 * 1024

export function sceneBackgroundImage(value) {
    if (value === undefined) return undefined
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_BACKGROUND_IMAGE_CHARS) {
        throw new DrawingError('invalidBackgroundImage')
    }
    if (!SCENE_BACKGROUND_IMAGE.test(value)) {
        throw new DrawingError('invalidBackgroundImage')
    }
    return value
}

// 接口取值的字段路径：只接受 a.b[0].c 这种点/下标访问，不执行任何表达式。
// `$` 单独出现表示整个响应体（设备点位接口返回裸标量 777 / true），其余 `$name` 仍是普通键。
// 因此 `$` 由 parseValuePath 单独识别，不会与普通键冲突。
//
// 数组根必须放行：`/users` 这类接口的响应根就是数组，试读面板摊平后第一条路径就是
// `[0].name`；若要求首段是标识符，用户点选字段后保存必然报 invalidBinding。
// 首段因此是二选一：`[n]` 起始的纯下标，或标识符；后续仍只允许 `.key` 与 `[n]`。
// 与 `api-value.mjs#parseValuePath`、`assets.mjs#VARIABLE_API_PATH`、Kotlin 侧
// `drawingApiPathPattern` 是同一套语法，改这里必须四处一起改。
const API_VALUE_PATH = /^(?:\[[0-9]{1,4}\]|[A-Za-z_$][A-Za-z0-9_$]*)(?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[[0-9]{1,4}\])*$/

/** 接口取值脚本上限：与后端校验一致；脚本只做取值，不做请求。 */
export const API_SCRIPT_MAX = 8192

/**
 * 接口取值：`code` 指向接口资产；取值方式二选一——
 * - `path`：`data.trend[0].value` 这种点/下标访问，标量场景最省；
 * - `script`：需要遍历、求和、拼字符串时写的取值脚本（VB 风格，沙箱解释执行）。
 * 两者都给时脚本优先，但仍然要求 path 合法，避免配置看起来生效实则被忽略。
 */
export function validateApiBinding(value) {
    if (value == null) return undefined
    fail(typeof value !== 'object' || Array.isArray(value), 'invalidBinding')
    fail(
        typeof value.code !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(value.code),
        'invalidBinding'
    )
    const hasPath = typeof value.path === 'string' && Boolean(value.path.trim())
    const script = typeof value.script === 'string' ? value.script : ''
    fail(!hasPath && !script.trim(), 'invalidBinding')
    if (hasPath) {
        fail(
            String(value.path).trim().length > 200 || !API_VALUE_PATH.test(String(value.path).trim()),
            'invalidBinding'
        )
    }
    fail(script.length > API_SCRIPT_MAX, 'invalidBinding')
    fail(
        !Number.isInteger(value.maxAgeMillis) || !finite(value.maxAgeMillis, 1000, 3600000),
        'invalidBinding'
    )
    return {
        code: value.code,
        ...(hasPath ? { path: String(value.path).trim() } : {}),
        ...(script.trim() ? { script } : {}),
        maxAgeMillis: value.maxAgeMillis
    }
}

export function validateBinding(value) {
    if (value == null) {
        return undefined
    }
    const hasSource = value.source != null
    const hasApi = value.api != null
    fail(value.openOnClick !== undefined && typeof value.openOnClick !== 'boolean', 'invalidBinding')
    let source
    if (hasSource) {
        fail(Boolean(value.api || value.variableId || value.deviceId || value.key), 'invalidBinding')
        try { source = normalizeDataSource(value.source) } catch { throw new DrawingError('invalidBinding') }
    } else if (hasApi) {
        // 接口取值与位号/点位互斥：同一个图元只有一个数据来源，避免两路读数互相覆盖。
        fail(Boolean(value.variableId || value.deviceId || value.key), 'invalidBinding')
    } else if (value.variableId != null) {
        fail(
            typeof value.variableId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value.variableId),
            'invalidBinding'
        )
        fail(Boolean(value.deviceId || value.key), 'invalidBinding')
    } else {
        fail(
            typeof value.deviceId !== 'string' ||
            !/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(value.deviceId),
            'invalidBinding'
        )
        fail(
            typeof value.key !== 'string' ||
            !value.key.trim() ||
            value.key.length > 100 ||
            /[\u0000-\u001f]/.test(value.key),
            'invalidBinding'
        )
    }
    fail(typeof value.unit !== 'string' || value.unit.length > 24, 'invalidBinding')
    fail(!Number.isInteger(value.decimals) || !finite(value.decimals, 0, 6), 'invalidBinding')
    fail(
        !Number.isInteger(value.maxAgeMillis) || !finite(value.maxAgeMillis, 1000, 3600000),
        'invalidBinding'
    )
    fail(
        typeof value.runningValue !== 'string' ||
        value.runningValue.length > 80 ||
        typeof value.alarmValue !== 'string' ||
        value.alarmValue.length > 80,
        'invalidBinding'
    )
    return {
        ...(hasSource
            ? { source }
            : hasApi
                ? { api: validateApiBinding(value.api) }
                : value.variableId
                    ? { variableId: value.variableId }
                    : { deviceId: value.deviceId, key: value.key }),
        ...(value.openOnClick !== undefined ? { openOnClick: value.openOnClick } : {}),
        unit: value.unit,
        decimals: value.decimals,
        maxAgeMillis: value.maxAgeMillis,
        runningValue: value.runningValue,
        alarmValue: value.alarmValue
    }
}

function drawingEventBindings(value) {
    try {
        return validateEventBindings(value)
    } catch {
        throw new DrawingError('invalidEventBindings')
    }
}

export const SHAPE_KINDS = [
    'rectangle',
    'roundedRectangle',
    'ellipse',
    'sector',
    'line',
    'polyline',
    'polygon',
    'bezier',
    'text'
]

const COMPLEX_SHAPE_DEFAULTS = {
    sector: { width: 160, height: 160, startAngle: -45, endAngle: 135 },
    polygon: {
        points: [
            { x: 80, y: 0 },
            { x: 160, y: 80 },
            { x: 80, y: 120 },
            { x: 0, y: 80 }
        ]
    },
    polyline: {
        fill: 'none',
        points: [
            { x: 0, y: 80 },
            { x: 50, y: 20 },
            { x: 110, y: 70 },
            { x: 160, y: 0 }
        ]
    },
    bezier: {
        fill: 'none',
        points: [
            { x: 0, y: 80 },
            { x: 40, y: 0 },
            { x: 120, y: 0 },
            { x: 160, y: 80 }
        ]
    }
}

function validatePoints(value, minimum, maximum) {
    fail(!Array.isArray(value) || value.length < minimum || value.length > maximum, 'invalidShape')
    return value.map((point) => {
        fail(!point || !finite(point.x, -8192, 8192) || !finite(point.y, -8192, 8192), 'invalidShape')
        return { x: point.x, y: point.y }
    })
}

export function validateShapeAnimations(value) {
    if (value == null) {
        return undefined
    }
    fail(typeof value !== 'object' || Array.isArray(value), 'invalidShapeAnimations')
    fail(
        Object.keys(value).some((key) => !Object.hasOwn(ANIMATION_TARGETS, key)),
        'invalidShapeAnimations'
    )
    const result = {}
    for (const [target, range] of Object.entries(ANIMATION_TARGETS)) {
        const mapping = value[target]
        if (mapping === undefined) {
            continue
        }
        fail(
            !mapping || typeof mapping !== 'object' || Array.isArray(mapping),
            'invalidShapeAnimations'
        )
        const fields = ['inputMin', 'inputMax', 'outputMin', 'outputMax']
        if (target === 'scale') fields.push('axis')
        fail(
            Object.keys(mapping).some((key) => !fields.includes(key)),
            'invalidShapeAnimations'
        )
        fail(
            !finite(mapping.inputMin, -1e12, 1e12) ||
            !finite(mapping.inputMax, -1e12, 1e12) ||
            mapping.inputMax <= mapping.inputMin ||
            !finite(mapping.outputMin, range[0], range[1]) ||
            !finite(mapping.outputMax, range[0], range[1]),
            'invalidShapeAnimations'
        )
        result[target] = {
            inputMin: mapping.inputMin,
            inputMax: mapping.inputMax,
            outputMin: mapping.outputMin,
            outputMax: mapping.outputMax,
            ...(target === 'scale' && mapping.axis !== undefined ? { axis: mapping.axis } : {})
        }
        fail(
            target === 'scale' &&
            mapping.axis !== undefined &&
            !['both', 'x', 'y'].includes(mapping.axis),
            'invalidShapeAnimations'
        )
    }
    fail(Object.keys(result).length === 0, 'invalidShapeAnimations')
    return result
}

const OUTPUT_MODES = ['auto', 'numeric', 'discrete', 'string']
const TEXT_ALIGNMENTS = ['left', 'center', 'right']
const NUMBER_FORMATS = ['decimal', 'scientific', 'hex', 'octal', 'binary']

export function validateShapeOutput(value, fontSize = 8) {
    if (value == null) return undefined
    fail(typeof value !== 'object' || Array.isArray(value), 'invalidShapeOutput')
    const allowed = [
        'mode',
        'alignment',
        'decimals',
        'integerDigits',
        'numberFormat',
        'trueText',
        'falseText',
        'overflow',
        'wrap',
        'autoFit',
        'minFontSize'
    ]
    fail(
        Object.keys(value).some((key) => !allowed.includes(key)),
        'invalidShapeOutput'
    )
    const mode = value.mode ?? 'auto'
    const alignment = value.alignment ?? 'center'
    const decimals = value.decimals ?? 2
    const integerDigits = value.integerDigits ?? 1
    const numberFormat = value.numberFormat ?? 'decimal'
    const trueText = value.trueText ?? '1'
    const falseText = value.falseText ?? '0'
    fail(!OUTPUT_MODES.includes(mode), 'invalidShapeOutput')
    fail(!TEXT_ALIGNMENTS.includes(alignment), 'invalidShapeOutput')
    fail(!Number.isInteger(decimals) || !finite(decimals, 0, 6), 'invalidShapeOutput')
    fail(!Number.isInteger(integerDigits) || !finite(integerDigits, 1, 12), 'invalidShapeOutput')
    fail(!NUMBER_FORMATS.includes(numberFormat), 'invalidShapeOutput')
    fail(typeof trueText !== 'string' || trueText.length > 80, 'invalidShapeOutput')
    fail(typeof falseText !== 'string' || falseText.length > 80, 'invalidShapeOutput')
    fail(mode !== 'numeric' && numberFormat !== 'decimal', 'invalidShapeOutput')
    // 文本溢出与运行期字号适配：只接受白名单，渲染器据此裁剪或缩放，不改设计文档。
    const overflow = value.overflow ?? 'show'
    const wrap = value.wrap ?? 'normal'
    const autoFit = value.autoFit === true
    const minFontSize = value.minFontSize ?? 8
    fail(!TEXT_OVERFLOWS.includes(overflow), 'invalidShapeOutput')
    fail(!TEXT_WRAPS.includes(wrap), 'invalidShapeOutput')
    fail(value.autoFit !== undefined && typeof value.autoFit !== 'boolean', 'invalidShapeOutput')
    fail(!Number.isInteger(minFontSize) || !finite(minFontSize, 6, 256), 'invalidShapeOutput')
    fail(autoFit && minFontSize > fontSize, 'invalidShapeOutput')
    return {
        mode,
        alignment,
        decimals,
        integerDigits,
        numberFormat,
        trueText,
        falseText,
        overflow,
        wrap,
        autoFit,
        minFontSize
    }
}

export function validateAnimationOrigin(value) {
    if (value == null) return undefined
    fail(
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).some((key) => !['x', 'y'].includes(key)) ||
        !finite(value.x, 0, 1) ||
        !finite(value.y, 0, 1),
        'invalidShapeAnimations'
    )
    return { x: value.x, y: value.y }
}

/** 显示条件：由画面运行态状态驱动，与属性变化规则互不替代。 */
export function visibleWhen(value) {
    try {
        return normalizeVisibleWhen(value)
    } catch {
        throw new DrawingError('invalidVisibleWhen')
    }
}

/** 装饰：任意图元都能挂背景/边框/阴影，因此校验只描述形状，不认识图元类型。 */
export function decoration(value) {
    try {
        return normalizeDecoration(value)
    } catch {
        throw new DrawingError('invalidDecoration')
    }
}

export function validateAppearanceRules(value) {
    if (value == null) {
        return []
    }
    fail(!Array.isArray(value) || value.length > 16, 'invalidAppearanceRules')
    return value.map((rule) => {
        fail(!rule || !APPEARANCE_OPERATORS.includes(rule.operator), 'invalidAppearanceRules')
        fail(!finite(rule.value, -1e15, 1e15), 'invalidAppearanceRules')
        if (rule.operator === 'between') {
            fail(!finite(rule.value2, -1e15, 1e15) || rule.value2 <= rule.value, 'invalidAppearanceRules')
        }
        fail(rule.fill !== undefined && !color(rule.fill), 'invalidAppearanceRules')
        fail(rule.stroke !== undefined && !color(rule.stroke), 'invalidAppearanceRules')
        fail(rule.hidden !== undefined && typeof rule.hidden !== 'boolean', 'invalidAppearanceRules')
        return {
            operator: rule.operator,
            value: rule.value,
            ...(rule.operator === 'between' ? { value2: rule.value2 } : {}),
            ...(rule.fill !== undefined ? { fill: rule.fill } : {}),
            ...(rule.stroke !== undefined ? { stroke: rule.stroke } : {}),
            ...(rule.hidden !== undefined ? { hidden: rule.hidden } : {})
        }
    })
}

// 基本图形只接收有限几何与纯色样式，禁止把导入对象直接透传给渲染器。
function validateShape(shape) {
    fail(!shape || !identifier(shape.id), 'invalidId')
    fail(!SHAPE_KINDS.includes(shape.kind), 'invalidShape')
    fail(!finite(shape.x, -8192, 8192) || !finite(shape.y, -8192, 8192), 'invalidGeometry')
    const minSize = shape.kind === 'line' ? 0 : 1
    fail(
        !finite(shape.width, minSize, 8192) || !finite(shape.height, minSize, 8192),
        'invalidGeometry'
    )
    fail(shape.width === 0 && shape.height === 0, 'invalidGeometry')
    fail(!finite(shape.scale, 0.25, 8) || !finite(shape.rotation, -360, 360), 'invalidGeometry')
    fail(
        !color(shape.fill) || !color(shape.stroke) || !finite(shape.strokeWidth, 0, 32),
        'invalidShape'
    )
    fail(
        typeof shape.text !== 'string' || shape.text.length > 2000 || !finite(shape.fontSize, 8, 256),
        'invalidShape'
    )
    let geometry = {}
    if (shape.kind === 'sector') {
        fail(
            !finite(shape.startAngle, -360, 360) ||
            !finite(shape.endAngle, -360, 360) ||
            Math.abs(shape.endAngle - shape.startAngle) < 1 ||
            Math.abs(shape.endAngle - shape.startAngle) > 360,
            'invalidShape'
        )
        geometry = { startAngle: shape.startAngle, endAngle: shape.endAngle }
    } else if (shape.kind === 'polygon') {
        geometry = { points: validatePoints(shape.points, 3, 64) }
    } else if (shape.kind === 'polyline') {
        geometry = { points: validatePoints(shape.points, 2, 64) }
    } else if (shape.kind === 'bezier') {
        geometry = { points: validatePoints(shape.points, 4, 4) }
    }
    const eventBindings = drawingEventBindings(shape.eventBindings)
    fail(shape.input && shape.binding?.source, 'invalidShapeInput')
    const visible = visibleWhen(shape.visibleWhen)
    fail(shape.hidden !== undefined && typeof shape.hidden !== 'boolean', 'invalidDocument')
    const decorationValue = decoration(shape.decoration)
    fail(shape.appearanceRules?.length && !shape.binding, 'invalidAppearanceRules')
    fail(shape.animations && !shape.binding, 'invalidShapeAnimations')
    fail(shape.output && (shape.kind !== 'text' || !shape.binding), 'invalidShapeOutput')
    fail(
        shape.animationOrigin && !shape.animations?.scale && !shape.animations?.rotation,
        'invalidShapeAnimations'
    )
    const {
        id,
        kind,
        x,
        y,
        width,
        height,
        scale,
        rotation,
        fill,
        stroke,
        strokeWidth,
        text,
        fontSize
    } = shape
    return {
        id,
        kind,
        x,
        y,
        width,
        height,
        scale,
        rotation,
        fill,
        stroke,
        strokeWidth,
        text,
        fontSize,
        ...(shape.binding ? { binding: validateBinding(shape.binding) } : {}),
        ...(shape.output ? { output: validateShapeOutput(shape.output, shape.fontSize) } : {}),
        ...(shape.input ? { input: validateShapeInput(shape.input) } : {}),
        ...(eventBindings.length ? { eventBindings } : {}),
        ...(visible ? { visibleWhen: visible } : {}),
        ...(shape.hidden ? { hidden: true } : {}),
        ...(decorationValue ? { decoration: decorationValue } : {}),
        ...(shape.animations ? { animations: validateShapeAnimations(shape.animations) } : {}),
        ...(shape.animationOrigin
            ? { animationOrigin: validateAnimationOrigin(shape.animationOrigin) }
            : {}),
        ...(shape.appearanceRules?.length
            ? { appearanceRules: validateAppearanceRules(shape.appearanceRules) }
            : {}),
        ...geometry
    }
}

/** 已固定的实例不随目录更新；旧文档仍保留按 code 解析的语义。 */
export function nodeSymbol(node, catalog = []) {
    return node.symbolSnapshot ?? findSymbol(node.symbol, catalog)
}

export function validateScene(value, catalog = [], options = {}) {
    fail(!value || value.version !== 1, 'invalidDocument')
    fail(!finite(value.width, 320, 8192) || !finite(value.height, 240, 8192), 'invalidDocument')
    fail(!Array.isArray(value.nodes) || !Array.isArray(value.connections), 'invalidDocument')
    fail(value.nodes.length > 500 || value.connections.length > MAX_CONNECTIONS, 'tooManyObjects')
    fail(value.shapes !== undefined && !Array.isArray(value.shapes), 'invalidDocument')
    fail((value.shapes?.length ?? 0) + value.nodes.length > 500, 'tooManyObjects')
    const ids = new Set()
    for (const node of value.nodes) {
        fail(!node || !identifier(node.id) || ids.has(node.id), 'invalidId')
        if (node.symbolSnapshot !== undefined) {
            fail(!validateComposition, 'compositionValidatorUnavailable')
            const snapshot = validateComposition(node.symbolSnapshot)
            fail(snapshot.code !== node.symbol, 'unknownSymbol')
        } else {
            fail(!catalog.some((entry) => entry.code === node.symbol), 'unknownSymbol')
        }
        fail(!finite(node.x, -8192, 8192) || !finite(node.y, -8192, 8192), 'invalidGeometry')
        fail(!finite(node.scale, 0.25, 8) || !finite(node.rotation, -360, 360), 'invalidGeometry')
        fail(
            typeof node.label !== 'string' ||
            node.label.length > 100 ||
            !SYMBOL_STATES.includes(node.state),
            'invalidDocument'
        )
        ids.add(node.id)
        validateBinding(node.binding)
        drawingEventBindings(node.eventBindings)
        visibleWhen(node.visibleWhen)
        // 符号图元与基本形状共用同一套线性几何动画：没有绑定就没有可映射的工程值。
        fail(node.animations && !node.binding, 'invalidShapeAnimations')
        if (node.animations) {
            validateShapeAnimations(node.animations)
        }
        fail(node.hidden !== undefined && typeof node.hidden !== 'boolean', 'invalidDocument')
        decoration(node.decoration)
        if (node.animationOrigin) {
            validateAnimationOrigin(node.animationOrigin)
            fail(
                !node.animations?.scale && !node.animations?.rotation,
                'invalidShapeAnimations'
            )
        }
    }
    for (const line of value.connections) {
        fail(!line || !identifier(line.id) || ids.has(line.id), 'invalidId')
        for (const end of [line.from, line.to]) {
            const node = [...value.nodes, ...(value.shapes ?? [])].find((item) => item.id === end?.node)
            fail(!node, 'missingNode')
            fail(
                !(line.kind === 'data' ? dataPorts(node) : nodeSymbol(node, catalog).ports).some((port) => port.id === end.port),
                'missingPort'
            )
        }
        fail(line.from.node === line.to.node, 'selfConnection')
        ids.add(line.id)
    }
    const shapes = (value.shapes ?? []).map((shape) => {
        const next = options.local ? validateShape(shape) : clampShapePosition(validateShape(shape), value.width, value.height)
        fail(ids.has(next.id), 'invalidId')
        ids.add(next.id)
        return next
    })
    validateDataGraph({ ...value, shapes })
    // 只返回已知字段，不把导入数据中的脚本或渲染器参数传给图形引擎。
    return {
        version: 1,
        width: value.width,
        height: value.height,
        ...(value.background !== undefined
            ? { background: sceneBackground(value.background) }
            : {}),
        ...(value.backgroundImage !== undefined
            ? { backgroundImage: sceneBackgroundImage(value.backgroundImage) }
            : {}),
        shapes,
        nodes: value.nodes.map(
            ({
                id,
                symbol,
                symbolSnapshot,
                x,
                y,
                scale,
                rotation,
                label,
                state,
                binding,
                config,
                eventBindings,
                animations,
                animationOrigin,
                decoration: decorationValue,
                hidden,
                visibleWhen: visibleWhenValue
            }) => {
                const position = options.local ? { x, y } : clampNodePosition(
                    { x, y, scale },
                    nodeSymbol({ symbol, symbolSnapshot }, catalog),
                    value.width,
                    value.height
                )
                return {
                    id,
                    symbol,
                    ...(symbolSnapshot ? { symbolSnapshot: validateSymbolDefinition(symbolSnapshot) } : {}),
                    x: position.x,
                    y: position.y,
                    scale,
                    rotation,
                    label,
                    state,
                    ...(binding ? { binding: validateBinding(binding) } : {}),
                    ...(eventBindings?.length ? { eventBindings: drawingEventBindings(eventBindings) } : {}),
                    ...(visibleWhen(visibleWhenValue) ? { visibleWhen: visibleWhen(visibleWhenValue) } : {}),
                    ...(hidden ? { hidden: true } : {}),
                    ...(decoration(decorationValue) ? { decoration: decoration(decorationValue) } : {}),
                    ...(animations ? { animations: validateShapeAnimations(animations) } : {}),
                    ...(animationOrigin
                        ? { animationOrigin: validateAnimationOrigin(animationOrigin) }
                        : {}),
                    ...(config !== undefined || Object.keys(normalizeSymbolConfig(symbol)).length
                        ? { config: normalizeSymbolConfig(symbol, config) }
                        : {})
                }
            }
        ),
        connections: value.connections.map(({ id, from, to, kind }) => ({
            id,
            ...(kind === 'data' ? { kind } : {}),
            from: { node: from.node, port: from.port },
            to: { node: to.node, port: to.port }
        }))
    }
}

// 一组绘图操作作为一个事务应用，校验失败时调用方仍保留原场景。
export function applyDrawingCommands(scene, commands, catalog = []) {
    fail(!Array.isArray(commands) || commands.length > 500, 'invalidCommands')
    const next = copy(validateScene(scene, catalog))
    for (const command of commands) {
        fail(!command || typeof command !== 'object', 'invalidCommands')
        switch (command.op) {
            case 'addShape': {
                next.shapes.push({
                    scale: 1,
                    rotation: 0,
                    width: 160,
                    height: 80,
                    fill: '#1e3a5f',
                    stroke: '#38bdf8',
                    strokeWidth: 2,
                    text: '',
                    fontSize: 24,
                    ...(COMPLEX_SHAPE_DEFAULTS[command.shape?.kind] ?? {}),
                    ...command.shape
                })
                break
            }
            case 'updateShape': {
                const shape = next.shapes.find((item) => item.id === command.id)
                fail(!shape, 'missingNode')
                fail(
                    !command.patch ||
                    Object.keys(command.patch).some(
                        (key) =>
                            ![
                                'x',
                                'y',
                                'width',
                                'height',
                                'scale',
                                'rotation',
                                'fill',
                                'stroke',
                                'strokeWidth',
                                'text',
                                'fontSize',
                                'points',
                                'startAngle',
                                'endAngle',
                                'binding',
                                'visibleWhen',
                                'hidden',
                                'decoration',
                                'appearanceRules',
                                'animations',
                                'animationOrigin',
                                'output',
                                'input',
                                'eventBindings'
                            ].includes(key)
                    ),
                    'invalidCommands'
                )
                Object.assign(shape, command.patch)
                break
            }
            case 'add': {
                next.nodes.push({
                    scale: 1,
                    rotation: 0,
                    label: '',
                    state: 'idle',
                    ...command.node
                })
                break
            }
            case 'update': {
                const node = next.nodes.find((item) => item.id === command.id)
                fail(!node, 'missingNode')
                fail(
                    !command.patch ||
                    Object.keys(command.patch).some(
                        (key) =>
                            ![
                                'x',
                                'y',
                                'scale',
                                'rotation',
                                'label',
                                'state',
                                'binding',
                                'config',
                                'eventBindings',
                                'visibleWhen',
                                'hidden',
                                'decoration',
                                'animations',
                                'animationOrigin'
                            ].includes(key)
                    ),
                    'invalidCommands'
                )
                Object.assign(node, command.patch)
                break
            }
            case 'remove': {
                fail(
                    !next.nodes.some((node) => node.id === command.id) &&
                    !next.connections.some((line) => line.id === command.id) &&
                    !next.shapes.some((shape) => shape.id === command.id),
                    'missingNode'
                )
                next.shapes = next.shapes.filter((shape) => shape.id !== command.id)
                next.nodes = next.nodes.filter((node) => node.id !== command.id)
                next.connections = next.connections.filter(
                    (line) =>
                        line.id !== command.id && line.from.node !== command.id && line.to.node !== command.id
                )
                break
            }
            case 'resize': {
                // 改画布尺寸：新增 1400×840 / 1040×640 这类整页级图元时，
                // 1440×900 的默认画布装不下第二颗 —— `clampNodePosition` 会把它夹回
                // 左上角，与第一颗整块重叠。落点算法（`composition/placement.mjs`）
                // 先算「需要多大」，再用这条指令把画布撑开，两者合成一个事务。
                fail(
                    !finite(command.width, 320, 8192) || !finite(command.height, 240, 8192),
                    'invalidDocument'
                )
                next.width = command.width
                next.height = command.height
                break
            }
            case 'connect': {
                next.connections.push({
                    id: command.id,
                    ...(command.kind ? { kind: command.kind } : {}),
                    from: command.from,
                    to: command.to
                })
                break
            }
            case 'disconnect': {
                fail(
                    !Array.isArray(command.ids) || !command.ids.length || command.ids.length > MAX_CONNECTIONS,
                    'invalidCommands'
                )
                const existing = new Set(next.connections.map((line) => line.id))
                const ids = new Set(command.ids)
                fail([...ids].some((id) => !existing.has(id)), 'missingConnection')
                next.connections = next.connections.filter((line) => !ids.has(line.id))
                break
            }
            default:
                throw new DrawingError('invalidCommands')
        }
    }
    return validateScene(next, catalog)
}

export function portPosition(scene, endpoint, catalog = [], kind) {
    const node = [...scene.nodes, ...(scene.shapes ?? [])].find((item) => item.id === endpoint.node)
    fail(!node, 'missingNode')
    const ports = kind === 'data' ? dataPorts(node) : nodeSymbol(node, catalog).ports
    const port = ports.find((item) => item.id === endpoint.port)
    fail(!port, 'missingPort')
    const angle = (node.rotation * Math.PI) / 180
    return {
        x: node.x + node.scale * (port.x * Math.cos(angle) - port.y * Math.sin(angle)),
        y: node.y + node.scale * (port.x * Math.sin(angle) + port.y * Math.cos(angle))
    }
}

const coordinate = (value) => Math.round(value * 1000) / 1000
const pointText = (point) => `${coordinate(point.x)} ${coordinate(point.y)}`

// Leafer 与 SVG 导出共同使用这一条受限路径生成链，避免两套几何结果漂移。
export function shapePath(shape) {
    if (shape.kind === 'line') {
        return `M 0 0 L ${coordinate(shape.width)} ${coordinate(shape.height)}`
    }
    if (shape.kind === 'sector') {
        const center = { x: shape.width / 2, y: shape.height / 2 }
        const radius = { x: shape.width / 2, y: shape.height / 2 }
        const angle = (degrees) => (degrees * Math.PI) / 180
        const edge = (degrees) => ({
            x: center.x + radius.x * Math.cos(angle(degrees)),
            y: center.y + radius.y * Math.sin(angle(degrees))
        })
        const start = edge(shape.startAngle)
        const end = edge(shape.endAngle)
        const sweep = shape.endAngle - shape.startAngle
        return `M ${pointText(center)} L ${pointText(start)} A ${coordinate(radius.x)} ${coordinate(radius.y)} 0 ${Math.abs(sweep) > 180 ? 1 : 0} ${sweep > 0 ? 1 : 0} ${pointText(end)} Z`
    }
    if (shape.kind === 'polygon' || shape.kind === 'polyline') {
        const [first, ...rest] = shape.points
        return `M ${pointText(first)} ${rest.map((point) => `L ${pointText(point)}`).join(' ')}${shape.kind === 'polygon' ? ' Z' : ''}`
    }
    if (shape.kind === 'bezier') {
        const [start, controlA, controlB, end] = shape.points
        return `M ${pointText(start)} C ${pointText(controlA)} ${pointText(controlB)} ${pointText(end)}`
    }
    throw new DrawingError('invalidShape')
}

export function connectionPath(scene, line, catalog = []) {
    const a = portPosition(scene, line.from, catalog, line.kind)
    const b = portPosition(scene, line.to, catalog, line.kind)
    const middle = (a.x + b.x) / 2
    return `M ${a.x} ${a.y} L ${middle} ${a.y} L ${middle} ${b.y} L ${b.x} ${b.y}`
}

const escapeXml = (value) =>
    String(value).replace(
        /[&<>"']/g,
        (char) =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&apos;'
            })[char]
    )

export function symbolSvgParts(code, state = 'idle', id = 'symbol', catalog = [], config = {}, decoration) {
    const colors = decoratePalette(symbolPalette(state), decoration)
    const paint = (value) => escapeXml(colors[value] ?? value ?? 'none')
    const definition = findSymbol(code, catalog)
    if (definition.composition) {
        const nested = exportSceneSvg(definition.composition.scene, definition.composition.definitions, { local: true })
        return nested.replace(/^<svg[^>]*>/, '<g>').replace(/<\/svg>$/, '</g>')
    }
    // HTML 图元导出：把同一份 foreignObject 快照内嵌成 <image>，导出图与画布一致。
    if (definition.html?.source) {
        const html = resolveSymbolHtml(definition, config).html
        if (html) {
            const href = htmlSymbolDataUrl({
                html,
                width: definition.width,
                height: definition.height,
                palette: colors
            })
            return `<image data-scada-id="${escapeXml(id + '_html')}" href="${escapeXml(href)}" x="0" y="0" width="${definition.width}" height="${definition.height}"/>`
        }
    }
    return resolveSymbolParts(definition, config).parts.map((part) => {
        const identity = `data-scada-id="${escapeXml(id + '_' + part.id)}"`
        if (part.image !== undefined) {
            return `<image ${identity} href="${escapeXml(part.image)}" x="${part.x}" y="${part.y}" width="${part.width}" height="${part.height}" preserveAspectRatio="xMidYMid meet"/>`
        }
        if (part.text !== undefined) {
            return `<text ${identity} x="${part.x}" y="${part.y}" text-anchor="middle" font-family="sans-serif" font-size="${part.fontSize}" fill="${paint(part.fill)}">${escapeXml(part.text)}</text>`
        }
        return `<path ${identity} d="${escapeXml(part.d)}" fill="${paint(part.fill)}" stroke="${paint(part.stroke)}" stroke-width="${part.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
    })
        .join('')
}

export function exportSymbolSvg(code, state = 'idle', catalog = []) {
    const { width, height } = findSymbol(code, catalog)
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${symbolSvgParts(code, state, code, catalog)}</svg>`
}

// 图形标识和文本均转义，导出结果与 Leafer 使用同一几何坐标。
function shapeSvg(shape) {
    const { width: w, height: h } = shape
    const style = `fill="${decoratedFill(shape)}" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"`
    const parts = {
        rectangle: () => `<rect width="${w}" height="${h}" ${style}/>`,
        roundedRectangle: () =>
            `<rect width="${w}" height="${h}" rx="${Math.min(16, w / 2, h / 2)}" ${style}/>`,
        ellipse: () => `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" ${style}/>`,
        line: () =>
            `<path d="${shapePath(shape)}" fill="none" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"/>`,
        sector: () => `<path d="${shapePath(shape)}" ${style}/>`,
        polygon: () => `<path d="${shapePath(shape)}" ${style}/>`,
        polyline: () =>
            `<path d="${shapePath(shape)}" fill="none" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"/>`,
        bezier: () =>
            `<path d="${shapePath(shape)}" fill="none" stroke="${shape.stroke}" stroke-width="${shape.strokeWidth}"/>`,
        text: () =>
            `<text y="${shape.fontSize}" font-family="sans-serif" font-size="${shape.fontSize}" xml:space="preserve" fill="${decoratedFill(shape)}">${escapeXml(shape.text)}</text>`
    }
    // 装饰矩形与画布共用 decorationBox 的几何：导出图的圆角/内边距/阴影与编辑器一致。
    const decoration = decorationSvg(shape.decoration, shape.width, shape.height)
    const opacity = decoration.opacity === 1 ? '' : ` opacity="${decoration.opacity}"`
    return `<g data-scada-id="${shape.id}"${opacity} transform="translate(${shape.x} ${shape.y}) rotate(${shape.rotation}) scale(${shape.scale})">${decoration.markup}${parts[shape.kind]()}</g>`
}

export function exportSceneSvg(input, catalog = [], options = {}) {
    const scene = validateScene(input, catalog, options)
    const lines = scene.connections
        .map(
            (line) =>
                `<path data-scada-id="${line.id}" d="${connectionPath(scene, line, catalog)}" fill="none" stroke="#38bdf8" stroke-width="5" stroke-linejoin="round"/>`
        )
        .join('')
    const nodes = scene.nodes
        .filter((node) => !node.hidden)
        .map((node) => {
            const definition = nodeSymbol(node, catalog)
            // 图元装饰与形状用同一份求值：背景在符号下方，整体透明度写在 <g> 上。
            const decoration = decorationSvg(node.decoration, definition.width, definition.height)
            const opacity = decoration.opacity === 1 ? '' : ` opacity="${decoration.opacity}"`
            return `<g data-scada-id="${node.id}"${opacity} transform="translate(${node.x} ${node.y}) rotate(${node.rotation}) scale(${node.scale})">${decoration.markup}${symbolSvgParts(node.symbol, node.state, node.id, [definition, ...catalog.filter((entry) => entry.code !== node.symbol)], node.config, node.decoration)}<text x="${definition.width / 2}" y="${definition.height + 20}" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#d8e7f0">${escapeXml(node.label)}</text></g>`
        })
        .join('')
    const shapes = scene.shapes.filter((shape) => !shape.hidden).map(shapeSvg).join('')
    // 画面自己声明了底色就用它；否则沿用深色底座（缩略图与 SVG 导出的既有外观）。
    // `local` 是组合图元的内嵌渲染：底色由外层画面决定，子场景不铺底。
    const background = options.local
        ? ''
        : `<rect width="100%" height="100%" fill="${scene.background ?? '#0f1b28'}"/>` +
          (scene.backgroundImage === undefined
              ? ''
              : `<image href="${scene.backgroundImage}" x="0" y="0" width="${scene.width}" height="${scene.height}" preserveAspectRatio="none"/>`)
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">${background}${lines}${shapes}${nodes}</svg>`
}

export function galleryScene(label, catalog = []) {
    return validateScene(
        {
            ...emptyScene(),
            height: 1100,
            nodes: catalog.map((entry, index) => ({
                id: `symbol-${index + 1}`,
                symbol: entry.code,
                label: label(entry.code),
                state: 'idle',
                x: 70 + (index % 6) * 225,
                y: 70 + Math.floor(index / 6) * 255,
                scale: 1.2,
                rotation: 0
            }))
        },
        catalog
    )
}

// 示例数据只用于展示图形组合，不代表真实设备或实时采样。
export function treatmentExample(label, catalog = []) {
    const nodes = [
        ['raw-water', 'vertical-tank', 80, 325, 1.3, 'idle'],
        ['pump-a', 'centrifugal-pump', 340, 220, 1, 'running'],
        ['pump-b', 'centrifugal-pump', 340, 485, 1, 'idle'],
        ['valve-a', 'control-valve', 535, 236, 0.75, 'running'],
        ['valve-b', 'gate-valve', 535, 501, 0.75, 'idle'],
        ['filter', 'filter', 755, 325, 1.3, 'running'],
        ['flow', 'flow-meter', 995, 350.6, 0.9, 'running'],
        ['clean-water', 'vertical-tank', 1190, 325, 1.3, 'idle'],
        ['pressure', 'pressure-gauge', 780, 110, 0.7, 'idle'],
        ['temperature', 'thermometer', 1220, 100, 0.7, 'idle']
    ].map(([id, symbol, x, y, scale, state]) => ({
        id,
        symbol,
        x,
        y,
        scale,
        state,
        rotation: 0,
        label: label(id)
    }))
    const pairs = [
        ['raw-water', 'pump-a'],
        ['raw-water', 'pump-b'],
        ['pump-a', 'valve-a'],
        ['pump-b', 'valve-b'],
        ['valve-a', 'filter'],
        ['valve-b', 'filter'],
        ['filter', 'flow'],
        ['flow', 'clean-water']
    ]
    return validateScene({
        ...emptyScene(),
        nodes,
        connections: pairs.map(([from, to], index) => ({
            id: `pipe-${index + 1}`,
            from: { node: from, port: 'out' },
            to: { node: to, port: 'in' }
        }))
    }, catalog)
}
