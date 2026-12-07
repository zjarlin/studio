import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSymbolBatch } from '../../../../common/components/canvas-kernel/frontend/catalog/symbol-database.mjs'
import { decorationBox, decorationSvg, normalizeDecoration } from '../frontend/graphics/decoration.mjs'
import { INSPECTOR_TABS, normalizeInspectorTab } from '../frontend/graphics/inspector-tabs.mjs'
import { applyDrawingCommands, exportSceneSvg, validateScene } from '../frontend/graphics/scene.mjs'
import {
    decorationSectionOn,
    rotateBy,
    scaleBy,
    toggleDecorationSection
} from '../frontend/graphics/selection-edit.mjs'

const SYMBOLS = await loadSymbolBatch(1)

const shape = (extra = {}) => ({
    id: 'shape',
    kind: 'rectangle',
    x: 100,
    y: 80,
    width: 160,
    height: 80,
    scale: 1,
    rotation: 0,
    fill: '#1e3a5f',
    stroke: '#38bdf8',
    strokeWidth: 2,
    text: '',
    fontSize: 20,
    ...extra
})
const scene = (objects = {}) => ({
    version: 1,
    width: 1440,
    height: 900,
    nodes: [],
    connections: [],
    shapes: [],
    ...objects
})
const node = (extra = {}) => ({
    id: 'pump1',
    symbol: 'centrifugal-pump',
    x: 100,
    y: 100,
    scale: 1,
    rotation: 0,
    label: '泵',
    state: 'idle',
    ...extra
})

test('装饰背景默认透明衬底且内边距参与包围盒', () => {
    const box = decorationBox({ background: { color: 'none', padding: 8, radius: 4 } }, 128, 128)
    assert.deepEqual(box.rect, {
        x: -8,
        y: -8,
        width: 144,
        height: 144,
        fill: undefined,
        stroke: undefined,
        strokeWidth: 0,
        cornerRadius: 4
    })
    assert.equal(box.opacity, 1)
})

test('关闭装饰可见性时只剩透明度，不再画外框', () => {
    const box = decorationBox({ enabled: false, background: { color: '#112233' } }, 128, 128)
    assert.equal(box.rect, null)
    assert.equal(box.opacity, 1)
    // 关闭状态下 opacity 依然生效：它是图元本身的不透明度，不是装饰的一部分。
    assert.equal(decorationBox({ enabled: false, opacity: 0.5 }, 128, 128).opacity, 0.5)
})

test('装饰未知字段与越界值被拒绝', () => {
    assert.throws(
        () => normalizeDecoration({ background: { color: '#ffffff', script: 'x' } }) ?? true,
        Error
    )
    assert.throws(() => normalizeDecoration({ background: { radius: 65 } }), /超出范围/)
    assert.throws(() => normalizeDecoration({ border: { color: 'none' } }), /装饰颜色/)
    assert.throws(() => normalizeDecoration('nope'), /应为对象/)
    assert.throws(() => normalizeDecoration({ opacity: 0.1 }), /超出范围/)
})

test('阴影透明度折进颜色，导出与画布同一份值', () => {
    const { rect } = decorationBox(
        { shadow: { color: '#000000', alpha: 0.35, blur: 8, x: 1, y: 2 } },
        100,
        50
    )
    assert.equal(rect.shadow.color, '#00000059')
    assert.equal(rect.shadow.box, true)
})

test('SVG 导出带上装饰与整体透明度，隐藏对象不出现', () => {
    const svg = exportSceneSvg(
        scene({
            shapes: [
                shape({ decoration: { background: { color: '#112233', padding: 6 }, opacity: 0.8 } }),
                shape({ id: 'gone', hidden: true })
            ],
            nodes: [node({ hidden: true })]
        }),
        SYMBOLS
    )
    assert.match(svg, /data-scada-decoration="1"/)
    assert.match(svg, /opacity="0\.8"/)
    assert.doesNotMatch(svg, /data-scada-id="gone"/)
    assert.doesNotMatch(svg, /data-scada-id="pump1"/)
    assert.equal(
        decorationSvg({ border: { color: '#38bdf8', width: 2, dash: 4 } }, 10, 10).markup.includes(
            'stroke-dasharray'
        ),
        true
    )
})

test('符号图元与形状都能保存装饰与隐藏标记', () => {
    const decoration = {
        background: { color: '#0b1a29', radius: 8, padding: 6 },
        border: { color: '#38bdf8', width: 2, radius: 8, dash: 0 },
        shadow: { color: '#000000', blur: 12, x: 0, y: 4, alpha: 0.35 },
        opacity: 0.9
    }
    const result = validateScene(
        scene({ nodes: [node({ decoration, hidden: true })], shapes: [shape({ decoration })] }),
        SYMBOLS
    )
    assert.deepEqual(result.nodes[0].decoration, decoration)
    assert.equal(result.nodes[0].hidden, true)
    assert.deepEqual(result.shapes[0].decoration, decoration)
    // 空对象等价于未配置：界面上开关关掉后不留半份装饰。
    assert.equal(
        validateScene(scene({ shapes: [shape({ decoration: {} })] }), SYMBOLS).shapes[0].decoration,
        undefined
    )
    assert.throws(
        () => validateScene(scene({ shapes: [shape({ hidden: 'yes' })] }), SYMBOLS),
        /invalidDocument/
    )
})

test('update 与 updateShape 都能写入装饰和隐藏，未知字段仍被拒绝', () => {
    const base = scene({ nodes: [node({})], shapes: [shape({})] })
    const next = applyDrawingCommands(base, [
        { op: 'update', id: 'pump1', patch: { hidden: true, decoration: { opacity: 0.5 } } },
        { op: 'updateShape', id: 'shape', patch: { hidden: true, decoration: { opacity: 0.6 } } }
    ], SYMBOLS)
    assert.equal(next.nodes[0].hidden, true)
    assert.equal(next.shapes[0].decoration.opacity, 0.6)
    assert.throws(
        () =>
            applyDrawingCommands(base, [
                { op: 'updateShape', id: 'shape', patch: { decoration: { evil: 1 } } }
            ], SYMBOLS),
        /invalidDecoration/
    )
    assert.throws(
        () => applyDrawingCommands(base, [{ op: 'update', id: 'pump1', patch: { hidden: 'x' } }], SYMBOLS),
        /invalidDocument/
    )
})

test('旋转按 ±360 环绕，缩放钳在 0.25..8', () => {
    assert.equal(rotateBy(350, 90), 80)
    assert.equal(rotateBy(-350, -90), -80)
    assert.equal(rotateBy(0, 90), 90)
    assert.equal(scaleBy(7, 1.25), 8)
    assert.equal(scaleBy(0.3, 0.8), 0.25)
})

test('装饰开关落默认值、关掉时删除该段', () => {
    const withBorder = toggleDecorationSection(undefined, 'border', true)
    assert.equal(withBorder.border.color, '#38bdf8')
    assert.equal(decorationSectionOn(withBorder, 'border'), true)
    assert.equal(decorationSectionOn(withBorder, 'shadow'), false)
    assert.equal(toggleDecorationSection(withBorder, 'border', false), undefined)
    // enabled:false 时工具条显示为全部关闭，避免开关与总开关互相打架。
    assert.equal(decorationSectionOn({ enabled: false, border: { color: '#fff' } }, 'border'), false)
})

test('属性面板页签：顺序固定，未知页签回落到常规页', () => {
    assert.deepEqual(INSPECTOR_TABS, [
        'capabilities',
        'basic',
        'geometry',
        'color',
        'decoration',
        'motion',
        'interaction',
        'data'
    ])
    assert.equal(normalizeInspectorTab('decoration'), 'decoration')
    assert.equal(normalizeInspectorTab('bogus'), 'basic')
    assert.equal(normalizeInspectorTab(undefined), 'basic')
})
