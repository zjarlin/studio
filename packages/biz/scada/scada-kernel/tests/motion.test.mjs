import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSymbolBatch } from '../../../../common/components/canvas-kernel/frontend/catalog/symbol-database.mjs'
import { evaluateShapeAnimations } from '../frontend/graphics/runtime.mjs'
import { applyDrawingCommands, validateScene } from '../frontend/graphics/scene.mjs'

const SYMBOLS = await loadSymbolBatch(1)

const binding = { deviceId: 'dev-1', key: 'level', unit: '', decimals: 1, maxAgeMillis: 30000, runningValue: '', alarmValue: '' }
const node = (extra = {}) => ({
    id: 'pump1',
    symbol: "centrifugal-pump",
    x: 100,
    y: 100,
    scale: 1,
    rotation: 0,
    label: '泵',
    state: 'idle',
    ...extra
})
const scene = (extra = {}) => ({
    version: 1,
    width: 1440,
    height: 900,
    nodes: [node(extra)],
    connections: []
})

const animations = {
    rotation: { inputMin: 0, inputMax: 100, outputMin: 0, outputMax: 180 },
    scale: { inputMin: 0, inputMax: 100, outputMin: 1, outputMax: 1.5, axis: 'y' }
}

test('符号图元接受与形状相同的几何动画配置', () => {
    const result = validateScene(scene({ binding, animations, animationOrigin: { x: 0.5, y: 0.8 } }), SYMBOLS)
    assert.deepEqual(result.nodes[0].animations, animations)
    assert.deepEqual(result.nodes[0].animationOrigin, { x: 0.5, y: 0.8 })
})

test('符号图元动画必须绑定位号或接口', () => {
    assert.throws(() => validateScene(scene({ animations }), SYMBOLS), /invalidShapeAnimations/)
})

test('符号图元动画输出范围与形状同一套约束', () => {
    assert.throws(
        () =>
            validateScene(
                scene({ binding, animations: { scale: { inputMin: 0, inputMax: 1, outputMin: 1, outputMax: 99 } } }),
                SYMBOLS
            ),
        /invalidShapeAnimations/
    )
    assert.throws(
        () => validateScene(scene({ binding, animations: { skew: { inputMin: 0, inputMax: 1, outputMin: 0, outputMax: 1 } } }), SYMBOLS),
        /invalidShapeAnimations/
    )
})

test('符号图元的变换中心只允许配合缩放或旋转', () => {
    assert.throws(
        () =>
            validateScene(
                scene({
                    binding,
                    animations: { x: { inputMin: 0, inputMax: 100, outputMin: 0, outputMax: 10 } },
                    animationOrigin: { x: 0.5, y: 0.5 }
                }),
                SYMBOLS
            ),
        /invalidShapeAnimations/
    )
})

test('update 指令可写节点动画，未知字段仍被拒绝', () => {
    const next = applyDrawingCommands(scene({ binding }), [
        { op: 'update', id: 'pump1', patch: { animations } }
    ], SYMBOLS)
    assert.deepEqual(next.nodes[0].animations, animations)
    assert.throws(
        () => applyDrawingCommands(scene({ binding }), [{ op: 'update', id: 'pump1', patch: { scripts: 'x' } }], SYMBOLS),
        /invalidCommands/
    )
})

test('节点动画求值把工程值线性映射到几何变化量并钳位', () => {
    assert.deepEqual(evaluateShapeAnimations(0, animations), {
        scaleX: 1,
        scaleY: 1,
        rotation: 0
    })
    assert.deepEqual(evaluateShapeAnimations(50, animations), {
        scaleX: 1,
        scaleY: 1.25,
        rotation: 90
    })
    // 越界钳位：不会把 300% 输出成 540°。
    assert.deepEqual(evaluateShapeAnimations(500, animations), {
        scaleX: 1,
        scaleY: 1.5,
        rotation: 180
    })
    assert.equal(evaluateShapeAnimations('bad', animations), undefined)
})
