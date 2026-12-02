import { validateSymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import assert from 'node:assert/strict'
import test from 'node:test'
// 图元定义在数据库里：单测真跑 SQLite 迁移链把 `iot_scada_asset` 读出来，不读任何 JSON 副本。
import { loadSymbolBatch } from '../../../../common/components/canvas-kernel/frontend/catalog/symbol-database.mjs'
import { compositionJson } from '../../../../common/components/canvas-kernel/frontend/composition/definition.mjs'
import {
    compositionDependencies,
    createCompositionSymbol,
    validateCompositionScene
} from '../frontend/graphics/composition/model.mjs'
import {
    applyDrawingCommands,
    connectionPath,
    emptyScene,
    exportSceneSvg,
    nodeSymbol,
    portPosition,
    validateScene
} from '../frontend/graphics/scene.mjs'

const INDUSTRIAL_SYMBOLS = await loadSymbolBatch(1)

const symbol = INDUSTRIAL_SYMBOLS.find((item) => item.ports.length > 1)
const node = (id, x = 100, extra = {}) => ({
    id,
    symbol: symbol.code,
    x,
    y: 100,
    scale: 1,
    rotation: 0,
    label: id,
    state: 'idle',
    ...extra
})
// 场景校验必须显式传目录：图元几何不再内置在代码里，运行时由数据库种子的同源夹具提供。
const scene = () =>
    validateScene(
        {
            ...emptyScene(),
            nodes: [node('a'), node('b', 350)],
            connections: [
                {
                    id: 'ab',
                    from: { node: 'a', port: symbol.ports[0].id },
                    to: { node: 'b', port: symbol.ports[1].id }
                }
            ]
        },
        INDUSTRIAL_SYMBOLS
    )
const options = { code: 'custom_panel', name: 'Panel' }
const pin = (definition, id = '10') => ({
    ...definition,
    assetVersion: { id, revision: 1 }
})

test('C1.2 外部连线映射到公开端口，保留局部锚点与连接语义', () => {
    const source = scene()
    source.nodes[0].rotation = 30
    source.nodes[0].scale = 1.5
    const before = structuredClone(source)
    const mapping = { id: 'supply', node: 'a', port: symbol.ports[0].id }
    const saved = createCompositionSymbol(source, INDUSTRIAL_SYMBOLS, {
        ...options, ids: ['a'], portMappings: [mapping]
    })
    assert.deepEqual(saved.composition.portMappings, [mapping])
    assert.deepEqual(saved.composition.scene.connections, [])
    const anchor = portPosition(saved.composition.scene, { node: 'a', port: mapping.port }, saved.composition.definitions)
    assert.ok(Math.abs(saved.ports[0].x - anchor.x) < 1e-9)
    assert.ok(Math.abs(saved.ports[0].y - anchor.y) < 1e-9)
    for (const field of ['medium', 'direction', 'mechanical']) {
        assert.equal(saved.ports[0][field], symbol.ports[0][field])
    }
    assert.deepEqual(source, before)
    assert.deepEqual(validateCompositionScene(JSON.parse(JSON.stringify(saved))), saved)
})

test('C2.1 嵌套公开端口能被新画面连接，父变换跟随固定快照', () => {
    const inner = pin(createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, {
        ...options, ids: ['a'], portMappings: [{ id: 'supply', node: 'a', port: symbol.ports[0].id }]
    }))
    const outer = pin(createCompositionSymbol({
        ...emptyScene(), nodes: [
            node('nested', 400, { symbol: inner.code, symbolSnapshot: inner, rotation: 90, scale: 0.75 })
        ]
    }, [inner], {
        code: 'custom_outer', name: 'Outer', portMappings: [
            { id: 'inlet', node: 'nested', port: 'supply' }
        ]
    }), '11')
    const view = validateScene({
        ...emptyScene(), nodes: [
            node('group', 400, { symbol: outer.code, symbolSnapshot: outer, rotation: 90, scale: 0.5 }),
            node('target', 700)
        ], connections: [{ id: 'pipe', from: { node: 'group', port: 'inlet' }, to: { node: 'target', port: symbol.ports[1].id } }]
    }, INDUSTRIAL_SYMBOLS)
    const position = portPosition(view, view.connections[0].from, INDUSTRIAL_SYMBOLS)
    assert.ok(Math.abs(position.x - (400 - outer.ports[0].y * 0.5)) < 1e-9)
    assert.ok(Math.abs(position.y - (100 + outer.ports[0].x * 0.5)) < 1e-9)
    assert.ok(connectionPath(view, view.connections[0], INDUSTRIAL_SYMBOLS).includes(String(position.x)))
    assert.deepEqual(validateScene(JSON.parse(JSON.stringify(view)), INDUSTRIAL_SYMBOLS), view)
})

test('C6.2 公开端口拒绝悬空映射、重复身份、伪造几何与连接语义', () => {
    const mapping = { id: 'supply', node: 'a', port: symbol.ports[0].id }
    const saved = createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, {
        ...options, ids: ['a'], portMappings: [mapping]
    })
    for (const mappings of [null, {}, [{ ...mapping, node: 'outside' }], [{ ...mapping, port: 'missing' }],
        [mapping, mapping], [mapping, { ...mapping, id: 'alias' }], [{ ...mapping, unknown: true }],
        Array.from({ length: 33 }, (_, i) => ({ ...mapping, id: `p${i}` }))]) {
        assert.throws(() => validateCompositionScene({ ...saved, composition: { ...saved.composition, portMappings: mappings } }))
    }
    for (const ports of [[], [{ ...saved.ports[0], x: saved.ports[0].x + 1 }],
    [{ ...saved.ports[0], medium: 'wrong' }], [{ ...saved.ports[0], direction: 'out' }]]) {
        assert.throws(() => validateCompositionScene({ ...saved, ports }))
    }
    assert.throws(() => createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, { ...options, ids: ['a'] }), /connections\/ab/)
})

test('C1.1 选择保存保留内部连线、相对位置、装饰，源图不变', () => {
    const source = scene()
    source.nodes[0].decoration = { opacity: 0.8 }
    const before = structuredClone(source)
    const result = createCompositionSymbol(source, INDUSTRIAL_SYMBOLS, options)
    assert.equal(result.composition.scene.nodes[1].x - result.composition.scene.nodes[0].x, 250)
    assert.deepEqual(result.composition.scene.connections, source.connections)
    assert.deepEqual(result.composition.scene.nodes[0].decoration, {
        opacity: 0.8
    })
    assert.deepEqual(source, before)
    assert.equal(result.composition.definitions.length, 1)
    assert.deepEqual(validateCompositionScene(JSON.parse(JSON.stringify(result))), result)
})

test('C1.2 跨边界连线和状态引用逐项确认，未处理拒绝', () => {
    const source = scene()
    source.nodes[0].visibleWhen = { key: 'enabled', operator: 'eq', value: true }
    const dependencies = compositionDependencies(source, ['a'])
    assert.deepEqual(
        dependencies.map((item) => item.path),
        ['nodes/a/visibleWhen', 'connections/ab']
    )
    assert.throws(
        () =>
            createCompositionSymbol(source, INDUSTRIAL_SYMBOLS, {
                ...options,
                ids: ['a']
            }),
        /nodes\/a\/visibleWhen/
    )
    const saved = createCompositionSymbol(source, INDUSTRIAL_SYMBOLS, {
        ...options,
        ids: ['a'],
        removeDependencies: dependencies.map((item) => item.path)
    })
    assert.equal(saved.composition.scene.nodes.length, 1)
    assert.equal(saved.composition.scene.connections.length, 0)
    assert.equal(saved.composition.scene.nodes[0].visibleWhen, undefined)
    assert.equal(source.connections.length, 1)
    assert.equal(source.nodes[0].visibleWhen.key, 'enabled')
})

test('C1.4 固定实例在目录变更或缺失后仍保留原定义，命令和导出不丢快照', () => {
    const definition = pin(createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, options))
    const drawing = validateScene(
        {
            ...emptyScene(),
            nodes: [
                node('instance', 100, {
                    symbol: definition.code,
                    symbolSnapshot: definition
                })
            ]
        },
        []
    )
    const updated = {
        ...definition,
        name: 'Changed',
        parts: [
            {
                id: 'new',
                d: 'M0 0L1 1',
                fill: 'none',
                stroke: 'warm',
                strokeWidth: 2
            }
        ]
    }
    assert.equal(nodeSymbol(drawing.nodes[0], [updated]).name, 'Panel')
    const moved = applyDrawingCommands(
        drawing,
        [{ op: 'update', id: 'instance', patch: { x: 140 } }],
        []
    )
    assert.deepEqual(moved.nodes[0].symbolSnapshot, definition)
    assert.match(exportSceneSvg(moved, []), /data-scada-id="a"/)
    assert.doesNotMatch(exportSceneSvg(moved, []), /data-scada-id="instance_new"/)
})

test('C2.1 嵌套结构与旋转局部坐标可往返', () => {
    const panel = pin(createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, options))
    const source = {
        ...emptyScene(),
        nodes: [
            node('panel', 500, {
                symbol: panel.code,
                symbolSnapshot: panel,
                rotation: 30
            })
        ]
    }
    const outer = createCompositionSymbol(source, [], {
        code: 'custom_workspace',
        name: 'Workspace'
    })
    assert.equal(outer.composition.definitions[0].composition.scene.nodes.length, 2)
    assert.equal(outer.composition.scene.nodes[0].rotation, 30)
    assert.equal(outer.composition.scene.nodes[0].symbolSnapshot, undefined)
    assert.deepEqual(validateCompositionScene(JSON.parse(JSON.stringify(outer))), outer)
})

test('C2.2 递归包含报告完整路径，不同分支重复合法', () => {
    const panel = pin(createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, options))
    const outer = createCompositionSymbol(
        {
            ...emptyScene(),
            nodes: [
                node('one', 100, { symbol: panel.code, symbolSnapshot: panel }),
                node('two', 700, { symbol: panel.code, symbolSnapshot: panel })
            ]
        },
        [],
        { code: 'custom_outer', name: 'Outer' }
    )
    assert.equal(outer.composition.definitions.length, 1)
    const invalid = structuredClone(outer)
    invalid.composition.definitions[0].code = 'custom_outer'
    assert.throws(() => validateSymbolDefinition(invalid), /custom_outer → custom_outer.*循环/)
})

test('C2.3 拒绝缺失版本、依赖、超限、非法JSON和不支持字段', () => {
    const panel = createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, options)
    const nested = {
        ...emptyScene(),
        nodes: [node('one', 100, { symbol: panel.code, symbolSnapshot: panel })]
    }
    assert.throws(
        () =>
            createCompositionSymbol(nested, [], {
                code: 'custom_outer',
                name: 'Outer'
            }),
        /缺少固定资产版本/
    )
    const missing = structuredClone(panel)
    missing.composition.definitions = []
    assert.throws(() => validateSymbolDefinition(missing), /依赖缺失/)
    const unsafe = structuredClone(panel)
    unsafe.composition.scene.nodes[0].renderer = { script: 'bad' }
    assert.throws(() => validateCompositionScene(unsafe), /renderer.*不支持/)
    const source = scene()
    source.nodes[0].unhandledBinding = { key: 'pageField' }
    assert.throws(
        () => createCompositionSymbol(source, INDUSTRIAL_SYMBOLS, options),
        /unhandledBinding.*不支持/
    )
    const unused = structuredClone(panel)
    unused.composition.definitions.push({ ...symbol, code: 'unused' })
    assert.throws(() => validateSymbolDefinition(unused), /未使用的依赖/)
    assert.throws(() => compositionJson({ function: () => 1 }), /JSON/)
    const circular = {}
    circular.child = circular
    assert.throws(() => compositionJson(circular), /循环/)
    assert.throws(() => compositionJson({ large: '中'.repeat(1500000) }), /4 MiB/)
    const tooMany = structuredClone(panel)
    tooMany.composition.scene.nodes = Array.from({ length: 501 }, (_, i) => node(`n${i}`))
    assert.throws(() => validateSymbolDefinition(tooMany), /局部场景/)
})

test('C2.3 展开预算按实例计数而非只算去重定义', () => {
    const panel = pin(createCompositionSymbol(scene(), INDUSTRIAL_SYMBOLS, options))
    const outer = createCompositionSymbol(
        {
            ...emptyScene(),
            nodes: [node('one', 100, { symbol: panel.code, symbolSnapshot: panel })]
        },
        [],
        { code: 'custom_outer', name: 'Outer' }
    )
    outer.composition.scene.nodes = Array.from({ length: 200 }, (_, i) => ({
        ...outer.composition.scene.nodes[0],
        id: `n${i}`
    }))
    assert.throws(() => validateSymbolDefinition(outer), /展开对象超过 500/)
})

test('C1.2 控制逻辑不能通过确认移除列表伪装成静态图元', () => {
    const control = { ...symbol, code: 'fbd-constant' }
    const source = {
        ...emptyScene(),
        nodes: [node('control', 100, { symbol: control.code, config: { value: 1 } })]
    }
    const dependencies = compositionDependencies(source)
    assert.equal(dependencies[0].kind, 'unsupported')
    assert.throws(
        () =>
            createCompositionSymbol(source, [control], {
                ...options,
                removeDependencies: dependencies.map((item) => item.path)
            }),
        /控制逻辑/
    )
})
