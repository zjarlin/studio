/**
 * 规则目录：动态事实 + 作用对象加载回归。
 *
 * 以前 catalog 把遥测事实写死成温度/压力/液位，targets 也共用这份假数据；
 * 这里验证事实来自物模型文档与已观测点位、每个节点只列自己挂载的属性，
 * 以及读取失败时只降级 diagnostics 不让 /catalog 变成 500。
 */
import { describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { loadThingModelFacts } from '../backend/service/rule-fact-source-loader.ts'
import { loadRuleFactCatalog } from '../backend/service/rule-catalog-loader.ts'
import { ruleSql } from '../backend/rule-sql.ts'

type Row = Record<string, unknown>

const modelDocument = JSON.stringify({
  properties: {
    temperature: { title: '温度', type: 'number', unit: '℃' },
    ph: { title: 'pH 值', type: 'number' },
  },
})
const componentDocument = JSON.stringify({
  properties: {
    vibration: { title: '振动', type: 'double', 'legacy:definition': { name: '电机振动' } },
  },
})

function fakeDb(rowsOf: (sql: string) => Row[]): {
  db: { connection: () => { dialect: 'postgres'; placeholder: 'numbered' }; query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: Row[]; rowCount: number }> }
  seen: string[]
} {
  const seen: string[] = []
  const db = {
    connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
    query: async (sql: string, _params: readonly unknown[] = []) => {
      seen.push(sql)
      return { rows: rowsOf(sql), rowCount: 0 }
    },
  }
  return { db, seen }
}

function rowsFor(sql: string): Row[] {
  if (sql.includes('JOIN iot_model_document m') && sql.includes('COMPONENT')) {
    return [{ node_id: '2001', component_key: 'motor', instance_key: 'main', document: componentDocument }]
  }
  if (sql.includes('JOIN iot_model_document m')) {
    return [
      { node_id: '1001', document: modelDocument },
      { node_id: '2001', document: modelDocument },
    ]
  }
  if (sql.includes('FROM iot_aggregate_latest l')) {
    return [
      { device_node_id: '2001', identifier: 'temperature', value: '26.5' },
      { device_node_id: '2001', identifier: 'pressure', value: '0.4' },
      { device_node_id: '2002', identifier: 'level', value: '1.2' },
    ]
  }
  if (sql.includes('JOIN iot_product')) {
    return [{ id: '1001', name: '污水泵产品' }, { id: '1002', name: null }]
  }
  return [
    { id: '2001', name: '1号泵', parent_id: '1001' },
    { id: '2002', name: '2号泵', parent_id: null },
  ]
}

describe('规则目录：遥测事实来自物模型与已观测点位', () => {
  test('静态假字段消失，动态属性按真实 identifier 生成事实码', async () => {
    const { db, seen } = fakeDb(rowsFor)
    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))

    for (const sql of seen) expect(sql).not.toContain('?')
    const codes = catalog.facts.map((fact) => fact.code)
    expect(codes).not.toContain('device.temperature')
    expect(codes).not.toContain('device.pressure')
    expect(codes).not.toContain('device.level')
    expect(codes).not.toContain('device.ph')
    expect(codes).not.toContain('product.temperature')
    // JVM 目录没有 product.status；执行期也不装载它，不能留在下拉里误导配置。
    expect(codes).not.toContain('product.status')
    expect(codes).toContain('device.status')

    expect(codes).toContain('device.telemetry.temperature')
    expect(codes).toContain('device.telemetry.ph')
    expect(codes).toContain('device.telemetry.motor.main.vibration')
    expect(codes).toContain('device.telemetry.pressure')
    expect(codes).toContain('device.telemetry.level')

    const temperature = catalog.facts.find((fact) => fact.code === 'device.telemetry.temperature')
    expect(temperature?.name).toBe('温度')
    expect(temperature?.unit).toBe('℃')
    expect(temperature?.dataType).toBe('NUMBER')
    expect(temperature?.operators).toContain('GT')
    const vibration = catalog.facts.find((fact) => fact.code === 'device.telemetry.motor.main.vibration')
    expect(vibration?.name).toBe('振动')
  })

  test('每个作用对象只列自己挂载的属性，设备带 PRODUCT 父节点', async () => {
    const { db } = fakeDb(rowsFor)
    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))

    expect(catalog.targets).toHaveLength(4)
    const products = catalog.targets.filter((target) => target.type === 'product')
    const devices = catalog.targets.filter((target) => target.type === 'device')
    expect(products.map((target) => target.id)).toEqual(['1001', '1002'])
    expect(products[0]?.name).toBe('污水泵产品')
    expect(products[1]?.name).toBe('1002')
    expect(devices.map((target) => target.parentId ?? null)).toEqual(['1001', null])

    expect(products[0]?.properties).toEqual(['device.telemetry.temperature', 'device.telemetry.ph'])
    expect(products[1]?.properties).toEqual([])
    expect(devices[0]?.properties).toEqual([
      'device.telemetry.temperature',
      'device.telemetry.ph',
      'device.telemetry.motor.main.vibration',
      'device.telemetry.pressure',
    ])
    expect(devices[1]?.properties).toEqual(['device.telemetry.level'])

    const assetProvider = catalog.diagnostics?.providers.find((provider) => provider.domain === 'asset-graph')
    expect(catalog.diagnostics?.targetCount).toBe(4)
    expect(assetProvider?.targetCount).toBe(4)
    expect(assetProvider?.sourceCount).toBe(2)
    expect(assetProvider?.details.deviceCount).toBe(2)

    const telemetryProvider = catalog.diagnostics?.providers.find((provider) => provider.domain === 'thing-model-telemetry')
    expect(telemetryProvider?.factCount).toBe(5)
    expect(telemetryProvider?.details.definedPropertyCount).toBe(5)
    expect(telemetryProvider?.details.observedIdentifierCount).toBe(3)
    expect(catalog.diagnostics?.providerFactCount).toBe(5)
  })

  test('物模型 events 生成事件与载荷字段事实，组件事件带实例前缀', async () => {
    const eventDocument = JSON.stringify({
      properties: { temperature: { title: '温度', type: 'number' } },
      events: {
        alarm: {
          title: '报警',
          data: {
            type: 'object',
            required: ['Severity'],
            properties: { Severity: { type: 'integer' }, Message: { type: 'string' } },
          },
        },
      },
    })
    const componentEventDocument = JSON.stringify({
      events: { fault: { title: '故障', data: { Level: { type: 'boolean' } } } },
    })
    const { db } = fakeDb((sql) => {
      if (sql.includes('JOIN iot_model_document m') && sql.includes('COMPONENT')) {
        return [{ node_id: '2001', component_key: 'motor', instance_key: 'main', document: componentEventDocument }]
      }
      if (sql.includes('JOIN iot_model_document m')) {
        return [{ node_id: '2001', document: eventDocument }]
      }
      if (sql.includes('FROM iot_aggregate_latest l') || sql.includes('iot_observed_event e')) return []
      if (sql.includes('JOIN iot_product')) return [{ id: '1001', name: '污水泵产品' }]
      return [{ id: '2001', name: '1号泵', parent_id: '1001' }]
    })
    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))

    const alarm = catalog.facts.find((fact) => fact.code === 'device.event.alarm')
    expect(alarm).toMatchObject({ name: '报警', dataType: 'BOOLEAN', sourceType: 'EVENT', aggregatable: false })
    expect(alarm?.allowedWindows).toEqual([])
    expect(catalog.facts.find((fact) => fact.code === 'device.event.alarm.Severity')).toMatchObject({
      dataType: 'NUMBER',
      sourceType: 'EVENT',
    })
    expect(catalog.facts.find((fact) => fact.code === 'device.event.alarm.Message')?.dataType).toBe('STRING')
    // `required` / `properties` / `type` 是 schema 关键字，不能变成可选事实。
    expect(catalog.facts.some((fact) => fact.code === 'device.event.alarm.required')).toBe(false)
    expect(catalog.facts.some((fact) => fact.code === 'device.event.alarm.properties')).toBe(false)

    expect(catalog.facts.some((fact) => fact.code === 'device.event.motor.main.fault')).toBe(true)
    expect(catalog.facts.some((fact) => fact.code === 'device.event.motor.main.fault.Level')).toBe(true)

    const device = catalog.targets.find((target) => target.id === '2001')
    expect(device?.properties).toContain('device.event.alarm')
    expect(device?.properties).toContain('device.event.motor.main.fault')
    const eventProvider = catalog.diagnostics?.providers.find((provider) => provider.domain === 'observed-event')
    expect(eventProvider?.factCount).toBe(5)
    expect(eventProvider?.details.definedEventCount).toBe(2)
    // 遥测 provider 只数遥测，不能把事件事实也算进去。
    const telemetryProvider = catalog.diagnostics?.providers.find((provider) => provider.domain === 'thing-model-telemetry')
    expect(telemetryProvider?.factCount).toBe(1)
  })

  test('事件 data 只展开真实载荷字段，标量约束与 schema 注解不生成事实', async () => {
    // 条件事件沿用 Kotlin 的标量载荷（上升沿直接发布工程值），因此
    // `{ type: 'number', minimum: 100 }` 提供“事件发生”与 `.value` 触发值，
    // 不能提供 `.minimum` / `.maximum` 之类约束关键字。
    const scalarDocument = JSON.stringify({
      events: {
        highPressure: {
          title: '高压',
          data: {
            type: 'number',
            minimum: 100,
            maximum: 300,
            unit: 'kPa',
            description: '压力上限',
            'x-widget': 'slider',
          },
        },
      },
    })
    // 旧模型的扁平 data 仍要识别真实字段，同时过滤标题、扩展与约束关键字。
    const flatDocument = JSON.stringify({
      events: {
        legacy: {
          title: '旧事件',
          data: {
            Code: { type: 'string' },
            Alert: { type: 'boolean' },
            title: '不是载荷字段',
            description: '不是载荷字段',
            'legacy:definition': { name: '旧扩展' },
          },
        },
      },
    })
    const { db } = fakeDb((sql) => {
      if (sql.includes('JOIN iot_model_document m') && sql.includes('COMPONENT')) return []
      if (sql.includes('JOIN iot_model_document m')) {
        return [
          { node_id: '2001', document: scalarDocument },
          { node_id: '2002', document: flatDocument },
        ]
      }
      if (sql.includes('FROM iot_aggregate_latest l') || sql.includes('iot_observed_event e')) return []
      if (sql.includes('JOIN iot_product')) return []
      return [
        { id: '2001', name: '1号泵', parent_id: null },
        { id: '2002', name: '2号泵', parent_id: null },
      ]
    })
    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))
    const codes = catalog.facts.map((fact) => fact.code)

    expect(codes).toContain('device.event.highPressure')
    expect(codes).toContain('device.event.highPressure.value')
    expect(catalog.facts.find((fact) => fact.code === 'device.event.highPressure.value')).toMatchObject({
      dataType: 'NUMBER',
      sourceType: 'EVENT',
    })
    expect(catalog.facts.find((fact) => fact.code === 'device.event.highPressure.value')?.operators)
      .toContain('GT')
    expect(codes).not.toContain('device.event.highPressure.minimum')
    expect(codes).not.toContain('device.event.highPressure.maximum')
    expect(codes).not.toContain('device.event.highPressure.unit')
    expect(codes).not.toContain('device.event.highPressure.description')
    expect(codes).not.toContain('device.event.highPressure.x-widget')

    expect(codes).toContain('device.event.legacy')
    expect(codes).toContain('device.event.legacy.Code')
    expect(codes).toContain('device.event.legacy.Alert')
    expect(codes).not.toContain('device.event.legacy.title')
    expect(codes).not.toContain('device.event.legacy.description')
    expect(codes).not.toContain('device.event.legacy.legacy:definition')

    const scalarDevice = catalog.targets.find((target) => target.id === '2001')
    expect(scalarDevice?.properties).toEqual([
      'device.event.highPressure',
      'device.event.highPressure.value',
    ])
    const flatDevice = catalog.targets.find((target) => target.id === '2002')
    expect(flatDevice?.properties).toEqual([
      'device.event.legacy',
      'device.event.legacy.Code',
      'device.event.legacy.Alert',
    ])
    const provider = catalog.diagnostics?.providers.find((item) => item.domain === 'observed-event')
    expect(provider?.factCount).toBe(5)
  })

  test('已观测事件补齐物模型未声明的事件键，并按设备节点租户收窄', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_node (
        id INTEGER PRIMARY KEY,
        source_id INTEGER,
        source_type TEXT,
        tenant_id INTEGER,
        archived INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE base_node_relation (
        from_node_id INTEGER NOT NULL,
        to_node_id INTEGER NOT NULL,
        relation TEXT NOT NULL
      );
      CREATE TABLE iot_model_document (id INTEGER PRIMARY KEY, document TEXT);
      CREATE TABLE iot_component_instance (
        id INTEGER PRIMARY KEY,
        component_key TEXT,
        instance_key TEXT
      );
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER PRIMARY KEY,
        identifier TEXT NOT NULL,
        value TEXT
      );
      CREATE TABLE iot_observed_event (
        id INTEGER PRIMARY KEY,
        device_node_id INTEGER NOT NULL,
        interaction_key TEXT NOT NULL
      );
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY,
        name TEXT,
        device_key TEXT,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY,
        name TEXT,
        product_key TEXT,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO iot_node(id, source_id, source_type, tenant_id, archived) VALUES
        (1, 11, 'iot_device', 9223372036854775807, 0),
        (2, 12, 'iot_device', 9223372036854775806, 0),
        (3, 13, 'iot_device', NULL, 0);
      INSERT INTO iot_device(id, name, device_key) VALUES
        (11, '1号泵', 'pump-1'),
        (12, '2号泵', 'pump-2'),
        (13, '全局泵', 'pump-3');
      INSERT INTO iot_observed_event(id, device_node_id, interaction_key) VALUES
        (10, 1, 'legacy_alarm'),
        (11, 2, 'adjacent_alarm'),
        (12, 3, 'global_alarm'),
        (13, 1, 'legacy_alarm');
    `)
    const db = {
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        const statement = raw.prepare(sql)
        const rows = statement.all(...(params as never[])) as Row[]
        return { rows, rowCount: rows.length }
      },
    }
    try {
      const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never), '9223372036854775807')
      const codes = catalog.facts.map((fact) => fact.code)
      expect(codes).toContain('device.event.legacy_alarm')
      expect(codes).toContain('device.event.global_alarm')
      expect(codes).not.toContain('device.event.adjacent_alarm')
      // 历史事件必须挂到真正发生过它的设备节点，选中该设备后前端才看得到。
      // 历史事件补到真正发生过它的设备节点上；相邻租户不可见。
      const own = catalog.targets.find((target) => target.id === '1')
      expect(own).toBeDefined()
      expect(own?.properties).toContain('device.event.legacy_alarm')
      expect(own?.properties).not.toContain('device.event.global_alarm')
      expect(catalog.targets.find((target) => target.id === '2')).toBeUndefined()
      expect(codes).toContain('device.event.global_alarm')
      expect(codes).not.toContain('device.event.adjacent_alarm')
      const provider = catalog.diagnostics?.providers.find((item) => item.domain === 'observed-event')
      expect(provider?.details.observedEventKeyCount).toBe(2)
      expect(provider?.factCount).toBe(2)
    } finally {
      raw.close()
    }
  })

  test('已观测事件表读取失败时不让目录 500，物模型事件仍保留', async () => {
    const eventDocument = JSON.stringify({ events: { alarm: { data: { Severity: { type: 'integer' } } } } })
    const { db } = fakeDb((sql) => {
      if (sql.includes('iot_observed_event')) throw new Error('relation "iot_observed_event" does not exist')
      if (sql.includes('JOIN iot_model_document m') && sql.includes('COMPONENT')) return []
      if (sql.includes('JOIN iot_model_document m')) return [{ node_id: '2001', document: eventDocument }]
      if (sql.includes('FROM iot_aggregate_latest l')) return []
      if (sql.includes('JOIN iot_product')) return []
      return [{ id: '2001', name: '1号泵', parent_id: null }]
    })
    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))
    expect(catalog.facts.some((fact) => fact.code === 'device.event.alarm')).toBe(true)
    const provider = catalog.diagnostics?.providers.find((item) => item.domain === 'observed-event')
    expect(provider?.error).toContain('iot_observed_event')
    expect(provider?.details.observedEventKeyCount).toBe(0)
  })

  test('装配私有能力的属性与事件在首次采样前进入目录，并按节点租户收窄', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_node (
        id INTEGER PRIMARY KEY,
        source_id INTEGER,
        source_type TEXT,
        tenant_id INTEGER,
        archived INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE base_node_relation (
        from_node_id INTEGER NOT NULL,
        to_node_id INTEGER NOT NULL,
        relation TEXT NOT NULL
      );
      CREATE TABLE iot_model_document (id INTEGER PRIMARY KEY, document TEXT);
      CREATE TABLE iot_component_instance (
        id INTEGER PRIMARY KEY,
        component_key TEXT,
        instance_key TEXT
      );
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER PRIMARY KEY,
        identifier TEXT NOT NULL,
        value TEXT
      );
      CREATE TABLE iot_observed_event (
        id INTEGER PRIMARY KEY,
        device_node_id INTEGER NOT NULL,
        interaction_key TEXT NOT NULL
      );
      CREATE TABLE iot_assembly_state (
        owner_id INTEGER PRIMARY KEY,
        private_model TEXT
      );
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY,
        name TEXT,
        device_key TEXT,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY,
        name TEXT,
        product_key TEXT,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO iot_node(id, source_id, source_type, tenant_id, archived) VALUES
        (1, 11, 'iot_device', 9223372036854775807, 0),
        (2, 12, 'iot_device', 9223372036854775806, 0),
        (3, 13, 'iot_device', NULL, 0),
        (4, 14, 'iot_device', 9223372036854775807, 1),
        (5, 51, 'iot_product', 9223372036854775807, 0);
      INSERT INTO iot_device(id, name, device_key) VALUES
        (11, '1号泵', 'pump-1'),
        (12, '2号泵', 'pump-2'),
        (13, '全局泵', 'pump-3'),
        (14, '归档泵', 'pump-4');
      INSERT INTO iot_product(id, name, product_key) VALUES (51, '污水泵产品', 'pump-product');
      INSERT INTO iot_assembly_state(owner_id, private_model) VALUES
        (1, '{"properties":{"localTemp":{"title":"现场温度","type":"number","unit":"℃"}},"events":{"overheat":{"title":"过热","data":{"type":"object","properties":{"Severity":{"type":"integer"},"Message":{"type":"string"}}}}}}'),
        (2, '{"events":{"adjacent_alarm":{"data":{"type":"number"}}}}'),
        (3, '{"events":{"global_alarm":{"data":{"type":"number"}}}}'),
        (4, '{"events":{"archived_alarm":{"data":{"type":"number"}}}}'),
        (5, '{"events":{"product_event":{"data":{"type":"number"}}}}');
    `)
    const db = {
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        const statement = raw.prepare(sql)
        return { rows: statement.all(...(params as never[])) as Row[], rowCount: 0 }
      },
    }
    try {
      const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never), '9223372036854775807')
      const codes = catalog.facts.map((fact) => fact.code)

      // 私有能力与本体模型同处一个无前缀命名空间：首次采样前就要能选到字段。
      const localTemp = catalog.facts.find((fact) => fact.code === 'device.telemetry.localTemp')
      expect(localTemp).toMatchObject({ name: '现场温度', unit: '℃', dataType: 'NUMBER', sourceType: 'TELEMETRY' })
      expect(localTemp?.operators).toContain('GT')

      const overheat = catalog.facts.find((fact) => fact.code === 'device.event.overheat')
      expect(overheat).toMatchObject({ name: '过热', dataType: 'BOOLEAN', sourceType: 'EVENT' })
      expect(catalog.facts.find((fact) => fact.code === 'device.event.overheat.Severity')?.dataType).toBe('NUMBER')
      expect(catalog.facts.find((fact) => fact.code === 'device.event.overheat.Message')?.dataType).toBe('STRING')
      // schema 关键字不能变成可选事实。
      expect(codes).not.toContain('device.event.overheat.properties')
      expect(codes).not.toContain('device.event.overheat.required')

      expect(codes).toContain('device.event.global_alarm')
      expect(codes).toContain('device.event.product_event')
      expect(codes).not.toContain('device.event.adjacent_alarm')
      expect(codes).not.toContain('device.event.archived_alarm')

      const own = catalog.targets.find((target) => target.id === '1')
      expect(own?.properties).toContain('device.telemetry.localTemp')
      expect(own?.properties).toContain('device.event.overheat')
      expect(own?.properties).toContain('device.event.overheat.Severity')
      // 私有能力只挂到声明它的节点；相邻租户与已归档节点既不可见也不贡献事实。
      expect(catalog.targets.find((target) => target.id === '2')).toBeUndefined()
      expect(catalog.targets.find((target) => target.id === '4')).toBeUndefined()
      const global = catalog.targets.find((target) => target.id === '3')
      expect(global?.properties).toContain('device.event.global_alarm')
      expect(global?.properties).not.toContain('device.event.overheat')
      const product = catalog.targets.find((target) => target.id === '5')
      expect(product?.properties).toContain('device.event.product_event')

      const telemetryProvider = catalog.diagnostics?.providers.find((item) => item.domain === 'thing-model-telemetry')
      expect(telemetryProvider?.details.privatePropertyCount).toBe(1)
      // 私有能力与节点共用租户谓词：本租户 2 个可见装配 + 全局 NULL 1 个；归档与相邻租户不计数。
      expect(telemetryProvider?.details.privateAssemblyCount).toBe(3)
      const eventProvider = catalog.diagnostics?.providers.find((item) => item.domain === 'observed-event')
      expect(eventProvider?.details.privateEventCount).toBe(3)
      expect(eventProvider?.error).toBeUndefined()
    } finally {
      raw.close()
    }
  })

  test('私有能力坏 JSON 与同键事件按“没有”处理，不让目录 500 也不覆盖模型定义', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_node (
        id INTEGER PRIMARY KEY,
        source_id INTEGER,
        source_type TEXT,
        tenant_id INTEGER,
        archived INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE base_node_relation (
        from_node_id INTEGER NOT NULL,
        to_node_id INTEGER NOT NULL,
        relation TEXT NOT NULL
      );
      CREATE TABLE iot_model_document (id INTEGER PRIMARY KEY, document TEXT);
      CREATE TABLE iot_component_instance (
        id INTEGER PRIMARY KEY,
        component_key TEXT,
        instance_key TEXT
      );
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER PRIMARY KEY,
        identifier TEXT NOT NULL,
        value TEXT
      );
      CREATE TABLE iot_observed_event (
        id INTEGER PRIMARY KEY,
        device_node_id INTEGER NOT NULL,
        interaction_key TEXT NOT NULL
      );
      CREATE TABLE iot_assembly_state (
        owner_id INTEGER PRIMARY KEY,
        private_model TEXT
      );
      CREATE TABLE iot_device (
        id INTEGER PRIMARY KEY,
        name TEXT,
        device_key TEXT,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE iot_product (
        id INTEGER PRIMARY KEY,
        name TEXT,
        product_key TEXT,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO iot_node(id, source_id, source_type, tenant_id, archived) VALUES
        (1, 11, 'iot_device', NULL, 0),
        (2, 12, 'iot_device', NULL, 0);
      INSERT INTO iot_device(id, name, device_key) VALUES
        (11, '1号泵', 'pump-1'),
        (12, '2号泵', 'pump-2');
      INSERT INTO iot_model_document(id, document) VALUES
        (100, '{"events":{"alarm":{"title":"模型报警","data":{"type":"object","properties":{"Severity":{"type":"integer"}}}}}}');
      INSERT INTO base_node_relation(from_node_id, to_node_id, relation) VALUES (2, 100, 'MODEL');
      INSERT INTO iot_assembly_state(owner_id, private_model) VALUES
        (1, '{not json'),
        (2, '{"events":{"alarm":{"title":"私有报警","data":{"type":"object","properties":{"Message":{"type":"string"}}}}}}');
    `)
    const db = {
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        const statement = raw.prepare(sql)
        return { rows: statement.all(...(params as never[])) as Row[], rowCount: 0 }
      },
    }
    try {
      const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never), null)
      const codes = catalog.facts.map((fact) => fact.code)
      expect(codes).toContain('device.event.alarm')
      expect(codes).toContain('device.event.alarm.Severity')
      // 同键事件的模型定义优先：私有 schema 的字段不进入目录。
      expect(codes).not.toContain('device.event.alarm.Message')
      const device = catalog.targets.find((target) => target.id === '2')
      expect(device?.properties).toContain('device.event.alarm.Severity')
      expect(device?.properties).not.toContain('device.event.alarm.Message')
      // 坏 JSON 的设备仍然出现在作用对象里，只是没有私有能力。
      const broken = catalog.targets.find((target) => target.id === '1')
      expect(broken).toBeDefined()
      expect(broken?.properties.some((code) => code.startsWith('device.event.'))).toBe(false)
      const provider = catalog.diagnostics?.providers.find((item) => item.domain === 'observed-event')
      expect(provider?.error).toBeUndefined()
    } finally {
      raw.close()
    }
  })

  test('私有能力表读取失败时保留其余来源，并把错误写进 diagnostics', async () => {
    const { db } = fakeDb((sql) => {
      if (sql.includes('iot_assembly_state')) throw new Error('column "private_model" does not exist')
      if (sql.includes('JOIN iot_model_document m') && sql.includes('COMPONENT')) return []
      if (sql.includes('JOIN iot_model_document m')) return [{ node_id: '2001', document: modelDocument }]
      if (sql.includes('FROM iot_aggregate_latest l')) return [{ device_node_id: '2001', identifier: 'pressure', value: '0.4' }]
      if (sql.includes('iot_observed_event')) return []
      if (sql.includes('JOIN iot_product')) return []
      return [{ id: '2001', name: '1号泵', parent_id: null }]
    })
    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))

    expect(catalog.facts.some((fact) => fact.code === 'device.telemetry.temperature')).toBe(true)
    expect(catalog.facts.some((fact) => fact.code === 'device.telemetry.pressure')).toBe(true)
    expect(catalog.targets.find((target) => target.id === '2001')?.properties).toContain('device.telemetry.temperature')
    const telemetryProvider = catalog.diagnostics?.providers.find((item) => item.domain === 'thing-model-telemetry')
    expect(telemetryProvider?.error).toContain('private_model')
    const eventProvider = catalog.diagnostics?.providers.find((item) => item.domain === 'observed-event')
    expect(eventProvider?.error).toContain('private_model')
  })

  test('图节点读取失败时保留基础事实与已加载事实，只把错误写进 diagnostics', async () => {
    const db = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: async (sql: string) => {
        if (sql.includes('JOIN iot_product')) throw new Error('relation "iot_node" does not exist')
        return { rows: rowsFor(sql), rowCount: 0 }
      },
    }

    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))
    expect(catalog.targets).toEqual([])
    expect(catalog.facts.length).toBeGreaterThan(0)
    expect(catalog.facts.some((fact) => fact.code === 'device.telemetry.temperature')).toBe(true)
    const assetProvider = catalog.diagnostics?.providers.find((provider) => provider.domain === 'asset-graph')
    expect(assetProvider?.error).toContain('iot_node')
  })

  test('物模型读取失败时不丢作用对象，错误计入 telemetry provider', async () => {
    const db = {
      connection: () => ({ dialect: 'postgres' as const, placeholder: 'numbered' as const }),
      query: async (sql: string) => {
        if (sql.includes('JOIN iot_model_document')) throw new Error('permission denied for table iot_model_document')
        return { rows: rowsFor(sql), rowCount: 0 }
      },
    }

    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))
    expect(catalog.targets).toHaveLength(4)
    expect(catalog.facts.some((fact) => fact.code === 'device.telemetry.temperature')).toBe(false)
    const telemetryProvider = catalog.diagnostics?.providers.find((provider) => provider.domain === 'thing-model-telemetry')
    expect(telemetryProvider?.error).toContain('iot_model_document')
  })

  test('已观测点位按设备节点租户收窄：只取本租户与 NULL 全局节点', async () => {
    const raw = new Database(':memory:')
    raw.exec(`
      CREATE TABLE iot_node (
        id INTEGER PRIMARY KEY,
        tenant_id INTEGER,
        archived INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE base_node_relation (
        from_node_id INTEGER NOT NULL,
        to_node_id INTEGER NOT NULL,
        relation TEXT NOT NULL
      );
      CREATE TABLE iot_model_document (id INTEGER PRIMARY KEY, document TEXT);
      CREATE TABLE iot_component_instance (
        id INTEGER PRIMARY KEY,
        component_key TEXT,
        instance_key TEXT
      );
      CREATE TABLE iot_aggregate_latest (
        device_node_id INTEGER PRIMARY KEY,
        identifier TEXT NOT NULL,
        value TEXT
      );
      INSERT INTO iot_node(id, tenant_id, archived) VALUES
        (1, 9223372036854775807, 0),
        (2, 9223372036854775806, 0),
        (3, NULL, 0);
      INSERT INTO iot_aggregate_latest(device_node_id, identifier, value) VALUES
        (1, 'own_point', '1'),
        (2, 'adjacent_point', '2'),
        (3, 'global_point', '3');
    `)
    const db = {
      connection: () => ({ dialect: 'sqlite' as const, placeholder: 'positional' as const }),
      query: async (sql: string, params: readonly unknown[] = []) => {
        const statement = raw.prepare(sql)
        return { rows: statement.all(...(params as never[])) as Row[], rowCount: 0 }
      },
    }
    try {
      const facts = await loadThingModelFacts(db as never, ruleSql(db as never), '9223372036854775807')
      expect(facts.facts.map((fact) => fact.code)).toEqual([
        'device.telemetry.own_point',
        'device.telemetry.global_point',
      ])
      expect(facts.observedIdentifierCount).toBe(2)
    } finally {
      raw.close()
    }
  })

  test('未声明物模型的观测点位按原始 JSON 数字推断类型，不把高精度整数误标成文本', async () => {    const { db } = fakeDb((sql) => {
      if (sql.includes('FROM iot_aggregate_latest l')) {
        return [
          { device_node_id: '2001', identifier: 'counter', value: '9007199254740993' },
          { device_node_id: '2001', identifier: 'serial', value: '"9007199254740993"' },
          { device_node_id: '2001', identifier: 'ratio', value: '20.5' },
          { device_node_id: '2001', identifier: 'enabled', value: 'true' },
        ]
      }
      return []
    })
    const facts = await loadThingModelFacts(db as never, ruleSql(db as never), null)

    // 原始 token 是数字，即便保真后进入规则事实会变成十进制文本，目录仍要给出数值算子。
    const counter = facts.facts.find((fact) => fact.code === 'device.telemetry.counter')
    expect(counter?.dataType).toBe('NUMBER')
    expect(counter?.operators).toContain('GT')
    // 显式写成 JSON 字符串的高精度整数仍按文本建模。
    expect(facts.facts.find((fact) => fact.code === 'device.telemetry.serial')?.dataType).toBe('STRING')
    expect(facts.facts.find((fact) => fact.code === 'device.telemetry.ratio')?.dataType).toBe('NUMBER')
    expect(facts.facts.find((fact) => fact.code === 'device.telemetry.enabled')?.dataType).toBe('BOOLEAN')
  })

  test('设备动作候选：属性裸标识与方法按节点归到对应设备，只读属性标 writable=false', async () => {
    const document = JSON.stringify({
      properties: {
        temperature: { title: '温度', type: 'number' },
        readonlyStatus: { title: '只读状态', type: 'string', readOnly: true },
      },
      actions: { startPump: { title: '启动水泵' } },
    })
    const { db } = fakeDb((sql) => {
      if (sql.includes('COMPONENT')) return []
      if (sql.includes('JOIN iot_model_document m')) return [{ node_id: '2001', document }]
      if (sql.includes('FROM iot_aggregate_latest l') || sql.includes('iot_observed_event e')) return []
      if (sql.includes('JOIN iot_product')) return []
      return [{ id: '2001', name: '1号泵', parent_id: null }]
    })
    const catalog = await loadRuleFactCatalog(db as never, ruleSql(db as never))
    const device = catalog.targets.find((target) => target.id === '2001')
    expect(device?.controlProperties).toEqual([
      { key: 'temperature', name: '温度', writable: true },
      { key: 'readonlyStatus', name: '只读状态', writable: false },
    ])
    expect(device?.controlActions).toEqual([{ key: 'startPump', name: '启动水泵' }])
  })
})
