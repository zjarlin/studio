import assert from 'node:assert/strict'
import test from 'node:test'
import { loadSymbolBatch } from '../../../../common/components/canvas-kernel/frontend/catalog/symbol-database.mjs'
import { EQUIPMENT_TYPES } from '../../scada-kernel/frontend/protocol/industrial-scene-dsl.mjs'
import { CONVERSION_OPTIONS_SCHEMA, DEFAULT_CONVERSION_OPTIONS, drawingToIndustrial, SYMBOL_EQUIPMENT_TYPES } from '../frontend/graphics/three-bridge/bridge.mjs'

const INDUSTRIAL_SYMBOLS = await loadSymbolBatch(1)
const EXPECTED_TYPES = EQUIPMENT_TYPES
const node = (id, symbol, x = 0, y = 0) => ({ id, symbol, x, y, scale: 1, rotation: 0, label: id, state: 'idle' })
const scene = (nodes, connections = [], shapes = []) => ({ version: 1, width: 1000, height: 800, nodes, connections, shapes })
const connected = () => scene([node('pumpA', 'centrifugal-pump'), node('tankA', 'vertical-tank', 400)], [{ id: 'lineA', from: { node: 'pumpA', port: 'out' }, to: { node: 'tankA', port: 'in' } }])
test('real catalog preserves topology, identifiers and source without changing input', () => {
    const drawing = connected()
    const before = structuredClone(drawing)
    const result = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
    assert.deepEqual(drawing, before)
    assert.equal(result.document.pipelines.length, 1)
    assert.deepEqual(result.document.pipelines[0].from, { equipment: 'pumpA', port: 'out' })
    assert.equal(result.document.equipment[1].type, 'tank')
    assert.equal(result.sources.lineA, 'lineA')
    // 内置图元已声明端口介质与方向，转换层不再需要「按设备类型猜介质」。
    assert.ok(!result.warnings.some(value => value.includes('没有声明端口介质')))
    assert.ok(!result.warnings.some(value => value.includes('没有声明端口方向')))
    assert.equal(result.document.equipment[0].ports.find(port => port.id === 'out').direction, 'out')
})
test('plan center differences honor explicit scale, schematic ignores pixel distances', () => {
    const drawing = connected()
    const plan = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS, { layout: 'plan', metersPerUnit: 0.02 }).document
    assert.ok(Math.abs(plan.equipment[1].position[0] - plan.equipment[0].position[0] - 8) < 1e-10)
    const first = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS).document
    drawing.nodes[1].x = 9000
    const second = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS).document
    assert.deepEqual(first.equipment.map(item => item.position), second.equipment.map(item => item.position))
})
test('unknown symbols and geometry are reported, explicit CAD shape overrides work', () => {
    const drawing = scene([node('pumpA', 'gear-pump'), node('unknownA', 'made-up')], [], [{ id: 'shapeA', kind: 'rectangle', x: 20, y: 30, width: 80, height: 50, text: 'CAD basin' }])
    const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
    assert.equal(report.document.equipment.length, 1)
    assert.ok(report.warnings.some(value => value.includes('unknownA: 不支持的图元')))
    assert.ok(report.warnings.some(value => value.includes('shapeA: 不支持的图元')))
    const converted = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS, { equipmentOverrides: { shapeA: { type: 'basin', size: [8, 3, 5] } } })
    assert.equal(converted.document.equipment[1].label, 'CAD basin')
    assert.equal(converted.document.equipment[1].type, 'basin')
})
test('unsupported connections and direction conflicts are never silently lost', () => {
    // 方向错必须丢线并报原因。
    const drawing = connected()
    drawing.connections[0].from.port = 'in'
    const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
    assert.equal(report.document.pipelines.length, 0)
    assert.ok(report.warnings.some(value => value.startsWith('lineA: 连接未转换')))
    // 但「风机 → 罐」这种水处理最常见的连线不能因为本模块的默认介质不同就被丢掉。
    drawing.nodes[0].symbol = 'fan'
    drawing.connections[0].from.port = 'out'
    assert.equal(drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS).document.pipelines.length, 1)
})

// 只说「连接未转换」用户不知道该改哪一侧；每种失败必须给唯一、可执行的原因。
test('each dropped connection reports one actionable reason', () => {
    const reasons = drawing => drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS).warnings.filter(value => value.includes('连接未转换'))

    // 推断出来的介质不一致不能否掉用户画的线：风机出风按 air、池子按 process，两边都是猜测。
    const inferred = connected()
    inferred.nodes[0].symbol = 'fan'
    assert.deepEqual(reasons(inferred), [])
    assert.equal(drawingToIndustrial(inferred, INDUSTRIAL_SYMBOLS).document.pipelines.length, 1)

    // 两侧都显式声明了介质且不通，才是真冲突。
    const medium = connected()
    const declared = {
        pumpA: { ports: [{ id: 'out', medium: 'air', direction: 'out', at: [1, 0, 0], diameter: 0.15 }] },
        tankA: { ports: [{ id: 'in', medium: 'process', direction: 'in', at: [-1, 0, 0], diameter: 0.15 }] }
    }
    assert.match(drawingToIndustrial(medium, INDUSTRIAL_SYMBOLS, { equipmentOverrides: declared }).warnings.find(v => v.includes('连接未转换')), /介质不一致：pumpA\.out 是 air，tankA\.in 是 process/)

    const direction = connected()
    direction.connections[0].from.port = 'in'
    assert.match(reasons(direction)[0], /起点端口 in 方向是 in/)

    const toDirection = connected()
    toDirection.connections[0].to.port = 'out'
    assert.match(reasons(toDirection)[0], /终点端口 out 方向是 out/)

    const missingPort = connected()
    missingPort.connections[0].from.port = 'nowhere'
    assert.match(reasons(missingPort)[0], /设备 pumpA 没有端口 nowhere/)

    const missingEquipment = connected()
    missingEquipment.connections[0].to.node = 'tankB'
    assert.match(reasons(missingEquipment)[0], /缺少设备 tankB/)

    const loop = connected()
    loop.connections[0].to = { node: 'pumpA', port: 'out' }
    assert.match(reasons(loop)[0], /自环/)
})

// 只有用户显式声明的介质才形成冲突；单侧显式时另一侧跟随，不产生无意义的报错。
test('explicit medium is authoritative and propagates to the inferred side', () => {
    const drawing = connected()
    const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS, {
        equipmentOverrides: { pumpA: { ports: [{ id: 'out', medium: 'air', direction: 'out', at: [1, 0, 0], diameter: 0.15 }] } }
    })
    assert.equal(report.document.pipelines.length, 1)
    assert.equal(report.document.pipelines[0].medium, 'air')
    // 罐子侧原本推断为 process，必须跟随显式的 air，否则文档自身校验会失败。
    const tank = report.document.equipment.find(item => item.id === 'tankA')
    const port = tank.ports.find(item => item.id === 'in')
    assert.equal(port.medium, 'air')
    assert.ok(!report.warnings.some(value => value.includes('连接未转换')))
})

// 逐台重复同一条假设会把真问题淹掉，必须合并成一条并按「设备.端口」列出。
// 内置图元已自带声明，兜底只发生在自定义图元上。
test('undeclared ports fall back once, not once per equipment', () => {
    const bare = { width: 128, height: 128, parts: [{ id: 'frame', d: 'M 8 8 H 120 V 120 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }], signals: [] }
    const custom = [
        { ...bare, code: 'custom_a', category: '项目图库', ports: [{ id: 'in', x: 8, y: 64 }, { id: 'out', x: 120, y: 64 }] },
        { ...bare, code: 'custom_b', category: '项目图库', ports: [{ id: 'in', x: 8, y: 64 }, { id: 'out', x: 120, y: 64 }] }
    ]
    const drawing = scene([node('a1', 'custom_a'), node('b1', 'custom_b', 400)])
    const report = drawingToIndustrial(drawing, custom, {
        equipmentOverrides: { a1: { type: 'pump' }, b1: { type: 'pump' } }
    })
    const assumptions = report.warnings.filter(value => value.includes('没有声明端口介质'))
    assert.equal(assumptions.length, 1)
    assert.match(assumptions[0], /^a1\.in、a1\.out、b1\.in、b1\.out:/)
    // 兜底后仍然是完整可用的端口，不能因为没声明就丢口。
    assert.equal(report.document.equipment[0].ports.length, 2)
})

// 水处理最常见的连线：曝气风机 → 曝气池。catalog 没有介质数据，旧逻辑把风机猜成 air、
// 池子猜成 process，再拿两个猜测互相比对，于是这条线永远转不出管线。
test('aeration fan to basin keeps the user topology despite inferred media', () => {
    const drawing = scene([node('fanA', 'fan'), node('tankA', 'vertical-tank', 400)], [
        { id: 'airLine', from: { node: 'fanA', port: 'out' }, to: { node: 'tankA', port: 'in' } }
    ])
    const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
    assert.equal(report.document.pipelines.length, 1)
    assert.equal(report.document.pipelines[0].medium, 'air')
    // 罐子的 in 口必须跟着变成 air，否则文档自身的端口/管线介质校验会失败。
    assert.equal(report.document.equipment.find(item => item.id === 'tankA').ports.find(port => port.id === 'in').medium, 'air')
    assert.ok(!report.warnings.some(value => value.includes('连接未转换')))
})

// 同一端口接两路不同介质（曝气池进水 + 进风）时，DSL 的一个端口只能有一个 medium，
// 必须按介质拆口，不能挑一个丢掉另一条线。
test('one port carrying two media is split instead of dropping a connection', () => {
    const drawing = scene([node('fanA', 'fan'), node('pumpA', 'gear-pump', 200), node('tankA', 'vertical-tank', 400)], [
        { id: 'airLine', from: { node: 'fanA', port: 'out' }, to: { node: 'tankA', port: 'in' } },
        { id: 'waterLine', from: { node: 'pumpA', port: 'out' }, to: { node: 'tankA', port: 'in' } }
    ])
    const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
    assert.equal(report.document.pipelines.length, 2)
    const tank = report.document.equipment.find(item => item.id === 'tankA')
    const inlet = tank.ports.filter(port => port.id.startsWith('in'))
    assert.equal(inlet.length, 2)
    assert.deepEqual(inlet.map(port => port.medium).sort(), ['air', 'process'])
    assert.ok(report.warnings.some(value => value.includes('tankA.in: 同时接了')))
    // 拆出来的端口 id 必须满足 DSL 的 ID_PATTERN，且两条线指向不同端口。
    for (const port of inlet) { assert.match(port.id, /^[A-Za-z][A-Za-z0-9_-]{0,63}$/) }
    assert.notEqual(report.document.pipelines[0].to.port, report.document.pipelines[1].to.port)
})

// 显式给了一台设备端口后，另一侧必须跟随，不能一半显式一半推断导致文档校验失败。
test('explicit ports on both sides with the same medium convert normally', () => {
    const ports = side => [{ id: side === 'from' ? 'out' : 'in', medium: 'sewage', direction: side === 'from' ? 'out' : 'in', at: [0, 0, 0], diameter: 0.2 }]
    const report = drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, {
        equipmentOverrides: { pumpA: { ports: ports('from') }, tankA: { ports: ports('to') } }
    })
    assert.equal(report.document.pipelines.length, 1)
    assert.equal(report.document.pipelines[0].medium, 'sewage')
})

// catalog 有 motor（单端口 shaft）；它是机械出轴而不是工艺介质口，必须能转换且不猜介质。
test('motor converts to the motor family without inventing process ports', () => {
    const drawing = scene([node('pumpA', 'centrifugal-pump'), node('motorA', 'motor', 400)])
    drawing.connections.push({ id: 'lineM', from: { node: 'motorA', port: 'shaft' }, to: { node: 'pumpA', port: 'in' } })
    const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
    const motor = report.document.equipment.find(item => item.id === 'motorA')
    assert.equal(motor.type, 'motor')
    assert.deepEqual(motor.ports, [])
    assert.equal(report.document.pipelines.length, 0)
    assert.ok(report.warnings.some(value => value.includes('motorA: 电机出轴是机械连接')))
    assert.ok(report.warnings.some(value => value.includes('设备 motorA 是电机，只有机械出轴')))
    assert.ok(!report.warnings.some(value => value.includes('motorA: 不支持的图元')))
})

// 需要冷却水等接口时仍可用 override 补端口。
test('motor accepts explicit ports override', () => {
    const ports = [{ id: 'cooling', medium: 'process', direction: 'in', at: [0, 0, 0], diameter: 0.05 }]
    const report = drawingToIndustrial(scene([node('motorA', 'motor')]), INDUSTRIAL_SYMBOLS, { equipmentOverrides: { motorA: { ports } } })
    assert.deepEqual(report.document.equipment[0].ports, ports)
})
test('invalid options, duplicate IDs, empty and wholly unsupported input fail', () => {
    for (const options of [{ metersPerUnit: 0 }, { metersPerUnit: NaN }, { layout: 'pixels' }, { spacing: -1 }, { rack: Infinity }, { equipmentOverrides: { absent: { type: 'pump' } } }]) {
        assert.throws(() => drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, options), /drawing-conversion/)
    }
    assert.throws(() => drawingToIndustrial(scene([]), INDUSTRIAL_SYMBOLS), /no supported equipment/)
    assert.throws(() => drawingToIndustrial(scene([node('x', 'made-up')]), INDUSTRIAL_SYMBOLS), /no supported equipment/)
    assert.throws(() => drawingToIndustrial(scene([node('x', 'gear-pump'), node('x', 'fan')]), INDUSTRIAL_SYMBOLS), /duplicate id/)
})
test('binding maps only explicit variable and unambiguous signal', () => {
    const drawing = connected()
    drawing.nodes[0].binding = { variableId: 'pump.running' }
    drawing.nodes[1].binding = { deviceId: 'deviceA', key: 'level' }
    const report = drawingToIndustrial(drawing, INDUSTRIAL_SYMBOLS)
    assert.deepEqual(report.document.equipment[0].binding, { running: 'pump.running' })
    assert.deepEqual(report.document.equipment[1].binding, {})
    assert.ok(report.warnings.some(value => value.includes('tankA: 绑定无法唯一映射')))
})

// 图元 → 设备族的映射是语义层，不是几何换算：必须可被宿主/模型覆盖，且非法值要显式报错。
test('symbol mapping is exported, frozen and covers the three new families', () => {
    assert.ok(Object.isFrozen(SYMBOL_EQUIPMENT_TYPES))
    assert.ok(Object.isFrozen(DEFAULT_CONVERSION_OPTIONS.symbolMapping))
    assert.equal(SYMBOL_EQUIPMENT_TYPES['centrifugal-pump'], 'pump')
    for (const code of ['filter', 'heat-exchanger', 'cooling-tower']) {
        assert.equal(SYMBOL_EQUIPMENT_TYPES[code], code)
    }
    // 仪表与管段没有对应的三维设备族：它们的语义是「读数」和「管线本身」，
    // 硬塞进某个设备族等于凭空造设备。除此之外的图元必须都有默认族。
    const noFamily = INDUSTRIAL_SYMBOLS.filter((symbol) => !SYMBOL_EQUIPMENT_TYPES[symbol.code]).map((symbol) => symbol.code)
    // 第十二轮新增的无族图元 12 个：星型卸料阀（3D 侧没有旋转阀族）、5 个仪表
    // （变送器 / 振动传感器 / 电能表 / 靶式开关，语义是读数而不是设备）与 6 个管件
    // （膨胀弯、固定支架、吊架、爆破片、防回流装置、空气隔断，语义就是管线本身）。
    // 第十三轮再新增 8 个：4 个仪表（密度计 / 压力开关 / 阀门定位器 / 称重变送器）
    // 与 4 个管件（阻火器 / 快速接头 / 活接头 / 金属软管），理由同上，不造设备。
    // 第十四轮再新增 6 个：4 个仪表（水分分析仪 / 腐蚀挂片 / 波纹管压力表 / 明渠流量计）
    // 与 2 个管件（呼吸管 / 八字盲板）—— 明渠流量计的量水堰是渠道构筑物，
    // 3D 侧没有堰族，塞进 basin 会凭空多出一座池子，所以同样不声明族。
    // 第十五轮再新增 6 个：2 个仪表（电导率变送器 / 余氯分析仪）与 4 个管件
    // （波纹膨胀节 / 视镜流量计 / 针孔排气阀 / 静电接地跨接）—— 语义是读数与管线本身，
    // 3D 侧没有对应的管件族，硬塞进某个设备族等于凭空造设备。
    // 第十六轮再新增 5 个：3 个仪表（超声流量计 / 漏氯检测仪 / 水样采集器）与 2 个管件
    // （脉动阻尼器 / 弹簧支吊架）—— 前者量的是管内流量、空气成分与采样容器，不是容器或泵；
    // 后者要么是管上附件、要么是结构件，3D 侧没有对应族，同样不造设备。
    assert.deepEqual(noFamily.sort(), [
        'air-diffuser', 'ammonia-meter', 'basket-strainer', 'bellows-pressure-gauge', 'chlorine-analyzer',
        'chlorine-leak-detector', 'cod-meter',
        'conductivity-meter', 'conductivity-transmitter', 'corrosion-coupon', 'density-meter',
        'dissolved-oxygen-meter', 'dp-transmitter', 'energy-meter', 'expansion-joint', 'flexible-joint', 'flow-meter',
        'flow-switch', 'fluoride-meter', 'h2s-meter', 'hardness-meter', 'level-gauge', 'level-switch',
        'magnetic-level-gauge', 'methane-detector', 'mlss-meter', 'moisture-analyzer', 'oil-in-water-meter',
        'open-channel-flow-meter', 'orp-meter', 'ph-meter',
        'pipe-air-gap', 'pipe-air-vent', 'pipe-anchor', 'pipe-backflow-preventer', 'pipe-blind-flange', 'pipe-breather', 'pipe-cap',
        'pipe-cross', 'pipe-drain', 'pipe-elbow', 'pipe-expansion-bellows', 'pipe-expansion-loop', 'pipe-flame-arrestor', 'pipe-flange', 'pipe-hanger',
        'pipe-hose', 'pipe-inspection-chamber', 'pipe-offset', 'pipe-orifice', 'pipe-pulsation-damper', 'pipe-quick-coupling', 'pipe-reducer',
        'pipe-rupture-disc', 'pipe-saddle', 'pipe-sampler', 'pipe-sight-flow', 'pipe-siphon', 'pipe-sleeve',
        'pipe-spectacle-blind', 'pipe-spring-support', 'pipe-static-ground', 'pipe-straight', 'pipe-support', 'pipe-tee', 'pipe-trap',
        'pipe-union', 'pipe-vent', 'pipe-wye',
        'pressure-gauge', 'pressure-switch', 'pressure-transmitter', 'radar-level', 'residual-chlorine-meter', 'rotameter',
        'rotary-valve', 'screw-conveyor', 'sight-glass', 'silica-meter', 'sludge-blanket-meter', 'sludge-moisture-meter',
        'static-mixer', 'temperature-transmitter', 'thermometer', 'toc-meter', 'total-nitrogen-meter', 'total-phosphorus-meter',
        'turbidity-meter', 'ultrasonic-flowmeter', 'ultrasonic-level', 'valve-positioner', 'vibration-sensor', 'water-sampler',
        'weighing-transmitter', 'y-strainer'
    ])
    // 映射表比 catalog 多出的 key 只允许是「族名 / 同义名别名」，供外部图纸
    // （或旧导出）直接拿族名当 symbolCode 时仍能转换；不能混进拼错的名字。
    const aliases = Object.keys(SYMBOL_EQUIPMENT_TYPES).filter(
        (code) => !INDUSTRIAL_SYMBOLS.some((symbol) => symbol.code === code)
    )
    assert.deepEqual(aliases.sort(), ['agitator', 'basin', 'blower', 'pump', 'tank', 'valve'])
    // 别名可以指向不同名的族（agitator→mixer、clarifier→circular-basin），
    // 但同名的族别名（pump/tank/...）必须自映射，否则就是笔误。
    for (const alias of aliases) {
        if (EQUIPMENT_TYPES.includes(alias)) assert.equal(SYMBOL_EQUIPMENT_TYPES[alias], alias)
    }
    assert.equal(SYMBOL_EQUIPMENT_TYPES.agitator, 'mixer')
    assert.equal(SYMBOL_EQUIPMENT_TYPES.clarifier, 'circular-basin')
})

// 两份事实源：catalog 的 EQUIPMENT_TYPE_BY_SYMBOL 是图元的语义声明，优先级高于本表的兜底。
// 任何一侧单独改动都会让「按钮路径」与「Agent / 自然语言路径」对同一图元得出不同设备族，
// 而且不会报错、只会静默走另一条分支 —— 所以两边必须逐条一致。
test('catalog declarations and the bridge mapping agree symbol by symbol', () => {
    for (const symbol of INDUSTRIAL_SYMBOLS) {
        const mapped = SYMBOL_EQUIPMENT_TYPES[symbol.code]
        assert.equal(mapped, symbol.equipmentType, `${symbol.code} 的 catalog 声明与 three-bridge 映射不一致`)
    }
})

test('explicit symbol mapping beats the catalog declaration; the default table only falls back', () => {
    // 默认映射表随模块发布，只做兜底：不传 mapping 时内置图元用自己声明的设备族。
    assert.equal(drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS).document.equipment[0].type, 'pump')
    // 但用户在图元→设备族面板上显式选的必须真的生效 —— 那正是「语义映射可配置」的落点。
    // 未显式覆盖的图元仍按声明走，不会被默认表连带改掉。
    const declared = drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, { symbolMapping: { 'centrifugal-pump': 'valve' } })
    assert.equal(declared.document.equipment[0].type, 'valve')
    const other = drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, { symbolMapping: { 'gate-valve': 'pump' } })
    assert.equal(other.document.equipment[0].type, 'pump')
    // 没有声明的图元（宿主自带库、旧导出）才走映射表，仍然是显式可配的。
    // 图元仍必须在 catalog 里：没有定义的 symbol 连端口与尺寸都没有，不能靠映射表凭空造设备。
    const bare = { width: 128, height: 128, parts: [{ id: 'frame', d: 'M 8 8 H 120 V 120 H 8 Z', fill: 'body', stroke: 'outline', strokeWidth: 2 }], signals: [], ports: [{ id: 'in', x: 8, y: 64 }, { id: 'out', x: 120, y: 64 }] }
    const custom = [{ ...bare, code: 'custom_pump', category: '项目图库' }]
    const viaMapping = drawingToIndustrial(
        scene([node('p1', 'custom_pump')]),
        custom,
        { symbolMapping: { custom_pump: 'valve' } }
    )
    assert.equal(viaMapping.document.equipment[0].type, 'valve')
    // catalog 里没有的 symbol 必须继续报「不支持」，不能被映射表悄悄救活：
    // 没有定义就没有端口与名义尺寸，硬转出来的设备只是一团空气。
    assert.throws(
        () => drawingToIndustrial(scene([node('p2', 'ghost')]), custom, { symbolMapping: { ghost: 'valve' } }),
        /no supported equipment/
    )
    // 用户显式覆盖仍然最高。
    const overridden = drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, { equipmentOverrides: { pumpA: { type: 'valve' } } })
    assert.equal(overridden.document.equipment[0].type, 'valve')
    // 拼错的族名不能静默降级成「不支持的图元」，必须直接报错并指出是哪条映射。
    assert.throws(
        () => drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, { symbolMapping: { 'centrifugal-pump': 'pumpx' } }),
        /invalid symbol mapping: centrifugal-pump → pumpx/
    )
    assert.throws(() => drawingToIndustrial(connected(), INDUSTRIAL_SYMBOLS, { symbolMapping: 'pump' }), /symbolMapping must be an object/)
})

test('symbol mapping option is exposed in the conversion schema', () => {
    const mapping = CONVERSION_OPTIONS_SCHEMA.properties.symbolMapping
    assert.equal(mapping.type, 'object')
    assert.equal(mapping.additionalProperties, false)
    assert.deepEqual(mapping.properties.filter.enum, EXPECTED_TYPES)
})

// 第十六轮新增 12 个图元：有族的 7 条必须真能转出声明的那一族（不是「catalog 里写了而已」），
// 无族的 5 条必须照旧报「不支持的图元」而不是被静默丢掉 —— 否则图纸上少一台设备没人知道。
test('sixteenth-round symbols either convert to the declared family or report why not', () => {
    // approximate=true 表示「3D 侧没有对应族，借了最近的族」，必须留近似告警；
    // 凝结水精处理混床的 filter 族本身就是对的（罐体 + 树脂层），不该报近似。
    const withFamily = {
        'steam-boiler': { family: 'tank', approximate: true },
        'plate-heat-exchanger': { family: 'heat-exchanger', approximate: true },
        'sludge-paste-pump': { family: 'pump', approximate: true },
        'vacuum-filter': { family: 'filter', approximate: true },
        'condensate-polisher': { family: 'filter', approximate: false },
        'disc-filter': { family: 'filter', approximate: true },
        'hypochlorite-generator': { family: 'tank', approximate: true }
    }
    for (const [code, { family, approximate }] of Object.entries(withFamily)) {
        const report = drawingToIndustrial(scene([node('n1', code)]), INDUSTRIAL_SYMBOLS)
        assert.equal(report.document.equipment.length, 1, code)
        assert.equal(report.document.equipment[0].type, family, code)
        assert.equal(report.document.equipment[0].type, SYMBOL_EQUIPMENT_TYPES[code], code)
        assert.ok(!report.warnings.some(value => value.includes('不支持的图元')), code)
        // 借族表达要留痕：形体不对时用户能在报告里找到原因，而不是以为转换丢东西了。
        const approximated = report.warnings.some(value => value.includes(`${code} 暂用 ${family} 设备族近似表达`))
        assert.equal(approximated, approximate, `${code} 的近似告警与借族口径不一致`)
        // 端口语义取自图元库自己的声明：介质与方向都不该再走兜底猜测。
        assert.ok(!report.warnings.some(value => value.includes('没有声明端口介质')), code)
        assert.ok(!report.warnings.some(value => value.includes('没有声明端口方向')), code)
    }

    const noFamily = ['ultrasonic-flowmeter', 'chlorine-leak-detector', 'water-sampler', 'pipe-pulsation-damper', 'pipe-spring-support']
    for (const code of noFamily) {
        assert.throws(() => drawingToIndustrial(scene([node('n1', code)]), INDUSTRIAL_SYMBOLS), /no supported equipment/, code)
        // 逃生口仍然在：宿主显式指定合法族就能转出，只是不主张语义。
        const rescued = drawingToIndustrial(scene([node('n1', code)]), INDUSTRIAL_SYMBOLS, { equipmentOverrides: { n1: { type: 'valve', size: [1, 1, 1] } } })
        assert.equal(rescued.document.equipment[0].type, 'valve', code)
        assert.ok(!rescued.warnings.some(value => value.includes('不支持的图元')), code)
    }

    // 新图元连出的管线走真实声明的端口（out → in，同为 process），不因新增而丢线。
    const linked = scene(
        [node('a', 'plate-heat-exchanger'), node('b', 'condensate-polisher', 400)],
        [{ id: 'l1', from: { node: 'a', port: 'out' }, to: { node: 'b', port: 'in' } },
        { id: 'l2', from: { node: 'b', port: 'out' }, to: { node: 'a', port: 'in' } }]
    )
    const report = drawingToIndustrial(linked, INDUSTRIAL_SYMBOLS)
    assert.equal(report.document.pipelines.length, 2)
    assert.deepEqual(report.document.pipelines.map(line => line.medium), ['process', 'process'])
    assert.ok(!report.warnings.some(value => value.includes('连接未转换')))
})
