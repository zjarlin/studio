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
import { ruleSql } from '../backend/sql.ts'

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
})
