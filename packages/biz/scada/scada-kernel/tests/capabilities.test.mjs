import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSymbolBatch } from '../../../../common/components/canvas-kernel/frontend/catalog/symbol-database.mjs'
import { capabilityPatch, DRAWING_CAPABILITIES } from '../frontend/graphics/capabilities.mjs'
import { decoratedFill, decoratePalette } from '../frontend/graphics/decoration.mjs'
import { evaluateShapeAnimations } from '../frontend/graphics/runtime.mjs'
import { applyDrawingCommands, exportSceneSvg, validateScene } from '../frontend/graphics/scene.mjs'

const SYMBOLS = await loadSymbolBatch(1)

const binding = {
    deviceId: 'device-1',
    key: 'speed',
    unit: '',
    decimals: 0,
    maxAgeMillis: 30000,
    runningValue: '',
    alarmValue: ''
}

const shape = (extra = {}) => ({
    id: 'shape-1',
    kind: 'rectangle',
    x: 20,
    y: 30,
    width: 120,
    height: 60,
    scale: 1,
    rotation: 0,
    fill: '#224466',
    stroke: '#ffffff',
    strokeWidth: 2,
    text: '',
    fontSize: 20,
    ...extra
})

const node = (extra = {}) => ({
    id: 'pump-1',
    symbol: 'centrifugal-pump',
    x: 80,
    y: 90,
    scale: 1,
    rotation: 0,
    label: 'Pump',
    state: 'idle',
    ...extra
})

const scene = (nodes = [], shapes = []) => ({
    version: 1,
    width: 640,
    height: 480,
    nodes,
    connections: [],
    shapes
})

test('capabilities compose and remove independently without mutating the source object', () => {
    const original = shape({
        decoration: { border: { color: '#abcdef', width: 2, radius: 8, dash: 0 } }
    })
    const before = structuredClone(original)
    const addColor = capabilityPatch(original, 'color', true)
    const colored = applyDrawingCommands(
        scene([], [original]),
        [{ op: 'updateShape', id: original.id, patch: addColor }],
        SYMBOLS
    )

    assert.deepEqual(original, before)
    assert.equal(colored.shapes[0].decoration.color, '#38bdf8')
    assert.deepEqual(colored.shapes[0].decoration.border, original.decoration.border)

    const removeColor = capabilityPatch(colored.shapes[0], 'color', false)
    const restored = applyDrawingCommands(
        colored,
        [{ op: 'updateShape', id: original.id, patch: removeColor }],
        SYMBOLS
    )
    assert.equal(restored.shapes[0].decoration.color, undefined)
    assert.deepEqual(restored.shapes[0].decoration.border, original.decoration.border)
    assert.equal(restored.shapes[0].fill, original.fill)
})

test('motion capability requires binding and uses the shared runtime geometry evaluator', () => {
    const plain = node()
    assert.throws(() => capabilityPatch(plain, 'motion', true), /动画需要先绑定数据/)

    const bound = node({ binding })
    const patch = capabilityPatch(bound, 'motion', true)
    const changed = applyDrawingCommands(
        scene([bound]),
        [{ op: 'update', id: bound.id, patch }],
        SYMBOLS
    )
    assert.equal(
        DRAWING_CAPABILITIES.find((entry) => entry.id === 'motion').active(changed.nodes[0]),
        true
    )
    assert.deepEqual(evaluateShapeAnimations(100, changed.nodes[0].animations), {
        rotation: 90
    })

    const removed = applyDrawingCommands(
        changed,
        [{ op: 'update', id: bound.id, patch: capabilityPatch(changed.nodes[0], 'motion', false) }],
        SYMBOLS
    )
    assert.equal(removed.nodes[0].animations, undefined)
    assert.deepEqual(removed.nodes[0].binding, binding)
})

test('color decorator changes symbol accents and shape fill, and survives scene serialization/export', () => {
    const palette = decoratePalette(
        {
            body: '#111111',
            outline: '#222222',
            accent: '#333333',
            accentDim: '#444444',
            muted: '#555555'
        },
        { color: '#aabbcc' }
    )
    assert.deepEqual(palette, {
        body: '#111111',
        outline: '#222222',
        accent: '#aabbcc',
        accentDim: '#aabbcc40',
        muted: '#555555'
    })

    const decoratedShape = shape({ decoration: { color: '#aabbcc' } })
    assert.equal(decoratedFill(decoratedShape), '#aabbcc')
    const normalized = validateScene(
        scene([node({ decoration: { color: '#aabbcc' } })], [decoratedShape]),
        SYMBOLS
    )
    const reloaded = validateScene(JSON.parse(JSON.stringify(normalized)), SYMBOLS)
    assert.equal(reloaded.nodes[0].decoration.color, '#aabbcc')
    assert.equal(reloaded.shapes[0].decoration.color, '#aabbcc')
    const svg = exportSceneSvg(reloaded, SYMBOLS)
    assert.match(svg, /fill="#aabbcc"/i)
    assert.match(svg, /data-scada-id="pump-1"/)
})

test('capability catalog exposes unique composable ids', () => {
    assert.deepEqual(
        DRAWING_CAPABILITIES.map((capability) => capability.id),
        ['color', 'motion', 'background', 'border', 'shadow', 'opacity']
    )
    assert.equal(
        new Set(DRAWING_CAPABILITIES.map((capability) => capability.id)).size,
        DRAWING_CAPABILITIES.length
    )
})

test('重新添加保留定制值，移除不会开启其它已隐藏装饰或改动画', () => {
    const original = node({
        binding,
        decoration: {
            enabled: false,
            color: '#123456',
            border: { color: '#abcdef', width: 3, radius: 4, dash: 2 }
        },
        animations: { rotation: { inputMin: 10, inputMax: 20, outputMin: 0, outputMax: 45 } }
    })
    const same = capabilityPatch(original, 'border', true)
    assert.deepEqual(same.decoration, original.decoration)
    assert.deepEqual(capabilityPatch(original, 'motion', true).animations, original.animations)
    const removed = { ...original, ...capabilityPatch(original, 'border', false) }
    assert.deepEqual(removed.decoration, { enabled: false, color: '#123456' })
    assert.deepEqual(removed.animations, original.animations)
    assert.throws(() => capabilityPatch(original, 'script', true), /不支持/)
})

test('颜色协议拒绝命名色、透明、短十六进制、URL 与非字符串', () => {
    for (const color of ['red', 'none', '#fff', 'url(https://example.test/a)', 123, null]) {
        assert.throws(
            () => validateScene(scene([node({ decoration: { color } })]), SYMBOLS),
            /invalidDecoration/
        )
        assert.throws(
            () => validateScene(scene([], [shape({ decoration: { color } })]), SYMBOLS),
            /invalidDecoration/
        )
    }
})
