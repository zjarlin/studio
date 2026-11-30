import { describe, expect, test } from 'bun:test'
import { PostgresDdlGenerator } from '../backend/ddl/postgres.ts'
import { descriptorsToSchema } from '../backend/schema/descriptors.ts'
import type { SchemaDriver } from '../backend/schema/adapter.ts'
import type { Introspector } from '../backend/introspector.ts'
import { compare } from '../backend/planner.ts'
import type { Schema } from '../backend/schema/model.ts'

/**
 * 描述符投影 —— 补 `createSchema()` 看不到的那 7 张表。
 *
 * 那 7 张建不出模型（复合主键，ts-grm 的 `model()` 只收一个 `idKey`），但**有实体声明**。
 * 少了这条投影，它们会被判成「库里多出来的表」—— 真库实测是 7 条 `drop table`，
 * 一起被误判的还有 8 张被前缀误纳入的历史表（那半由 `ManagedScope` 修掉）。
 */

/**
 * 测试用 driver —— 与 `PostgresDriver.typeName()` 的映射逐条对应。
 *
 * 不 `new PostgresDriver(pool)` 是因为那条路要一个真的 pg 连接池；而本用例要钉的是
 * 「描述符的类型词 → 方言类型字符串」这一步，与连接无关。
 * 映射值抄自 `@ts-grm/sql` 的 `typeName()`（`postgres_driver.ts`）。
 */
const driver: SchemaDriver = {
  typeName: (column) => {
    switch ((column.type as { kind: string }).kind) {
      case 'STR':
        return 'text'
      case 'BOOL':
        return 'boolean'
      case 'I16':
        return 'smallint'
      case 'I32':
        return 'integer'
      case 'I64':
        return 'bigint'
      case 'F64':
        return 'double precision'
      default:
        throw new Error(`测试 driver 不认识的 kind: ${(column.type as { kind: string }).kind}`)
    }
  },
}

const descriptor = (
  tableName: string,
  columns: Array<[string, string, { primary?: boolean; nullable?: boolean }?]>,
) => ({
  name: tableName,
  tableName,
  columns: Object.fromEntries(
    columns.map(([name, type, extra]) => [
      name,
      { type, name, ...(extra?.primary === true ? { primary: true } : {}), ...(extra?.nullable === true ? { nullable: true } : {}) },
    ]),
  ),
})

describe('descriptorsToSchema：复合主键表', () => {
  test('多个 primary 合成一条 PRIMARY_KEY 约束', () => {
    const schema = descriptorsToSchema(
      [descriptor('system_user_role', [['user_id', 'bigint', { primary: true }], ['role_id', 'bigint', { primary: true }]])],
      driver,
    )
    expect(schema.tables).toHaveLength(1)
    const table = schema.tables[0]!
    expect(table.name).toBe('system_user_role')
    expect(table.constraints).toHaveLength(1)
    expect(table.constraints[0]).toMatchObject({
      kind: 'PRIMARY_KEY',
      columns: ['user_id', 'role_id'],
    })
  })

  test('三列复合主键（iot_scada_page_release）', () => {
    const schema = descriptorsToSchema(
      [
        descriptor('iot_scada_page_release', [
          ['tenant_id', 'bigint', { primary: true }],
          ['code', 'varchar', { primary: true }],
          ['revision', 'bigint', { primary: true }],
          ['name', 'varchar', { nullable: true }],
        ]),
      ],
      driver,
    )
    expect(schema.tables[0]!.constraints[0]).toMatchObject({
      kind: 'PRIMARY_KEY',
      columns: ['tenant_id', 'code', 'revision'],
    })
  })

  test('没有 primary 列时不给主键约束（不猜）', () => {
    const schema = descriptorsToSchema([descriptor('t', [['a', 'bigint']])], driver)
    expect(schema.tables[0]!.constraints).toEqual([])
  })

  test('受管约束种类只有主键（与 tableDefsToSchema 同口径）', () => {
    const schema = descriptorsToSchema([descriptor('t', [['a', 'bigint', { primary: true }]])], driver)
    expect(schema.tables[0]!.managedConstraintKinds).toEqual(['PRIMARY_KEY'])
  })
})

describe('descriptorsToSchema：类型映射与口径', () => {
  test('类型由 driver 给，不自己写表', () => {
    const schema = descriptorsToSchema(
      [
        descriptor('t', [
          ['a', 'bigint'],
          ['b', 'integer'],
          ['c', 'varchar'],
          ['d', 'boolean'],
          ['e', 'double precision'],
          ['f', 'simple-json'],
        ]),
      ],
      driver,
    )
    expect(schema.tables[0]!.columns.map((c) => c.type)).toEqual([
      'bigint',
      'integer',
      'text',
      'boolean',
      'double precision',
      // simple-json 与 varchar 同走 STR，本仓都是文本列
      'text',
    ])
  })

  test('未知类型直接抛错，不回落成 text', () => {
    // 回落会把「模型声明了一个本投影不认识的类型」变成「目标态是 text」，
    // 从而生成一条把列改成 text 的迁移 —— 静默改类型是最坏的一类。
    expect(() => descriptorsToSchema([descriptor('t', [['a', 'numeric']])], driver)).toThrow(
      /没有对应的 ts-grm ScalarKind/,
    )
  })

  test('nullable 省略 = NOT NULL（与 ColumnSpec 语义一致）', () => {
    const schema = descriptorsToSchema(
      [descriptor('t', [['a', 'bigint'], ['b', 'bigint', { nullable: true }]])],
      driver,
    )
    expect(schema.tables[0]!.columns.map((c) => c.nullable)).toEqual([false, true])
  })

  test('默认值默认不管理（与 tableDefsToSchema 的 columnDefaultsManaged: false 同口径）', () => {
    const withDefault = {
      name: 't',
      tableName: 't',
      columns: { a: { type: 'integer', name: 'a', default: 0 } },
    }
    expect(descriptorsToSchema([withDefault], driver).tables[0]!.columns[0]!.default).toBeUndefined()
    expect(
      descriptorsToSchema([withDefault], driver, { columnDefaultsManaged: true }).tables[0]!.columns[0]!
        .default,
    ).toBe('0')
  })

  test('tables 选项只投影指定表', () => {
    const schema = descriptorsToSchema(
      [descriptor('a', [['id', 'bigint', { primary: true }]]), descriptor('b', [['id', 'bigint', { primary: true }]])],
      driver,
      { tables: ['b'] },
    )
    expect(schema.tables.map((t) => t.name)).toEqual(['b'])
  })
})

describe('descriptorsToSchema × compare：补上之后不再被判成多出来的表', () => {
  const introspectorOf = (schema: Schema): Introspector => ({
    dialect: 'postgres',
    async introspect() {
      return schema
    },
  })

  test('复合主键表在目标态里 → 无 DROP_TABLE', async () => {
    // 现状：库里就是这张表（两列 + 复合主键）
    const actual: Schema = descriptorsToSchema(
      [descriptor('system_user_role', [['user_id', 'bigint', { primary: true }], ['role_id', 'bigint', { primary: true }]])],
      driver,
    )
    const result = await compare({
      introspector: introspectorOf(actual),
      // 目标态也来自同一份投影 —— 两侧一致
      targetSchema: async () => actual,
      ddl: new PostgresDdlGenerator(),
      managed: { tables: ['system_user_role'] },
    })
    expect(result.diff.changes).toEqual([])
    expect(result.diff.destructive).toEqual([])
  })

  test('目标态缺这张表时才会报 DROP（证明上一条不是因为「没比」）', async () => {
    const actual: Schema = descriptorsToSchema(
      [descriptor('system_user_role', [['user_id', 'bigint', { primary: true }], ['role_id', 'bigint', { primary: true }]])],
      driver,
    )
    const result = await compare({
      introspector: introspectorOf(actual),
      targetSchema: async () => ({ tables: [] }),
      ddl: new PostgresDdlGenerator(),
      managed: { tables: ['system_user_role'] },
    })
    expect(result.diff.destructive).toHaveLength(1)
    expect(result.diff.destructive[0]).toMatchObject({ kind: 'DROP_TABLE', table: 'system_user_role' })
  })
})
