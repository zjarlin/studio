import { describe, expect, test } from 'bun:test'
import { PostgresDdlGenerator } from '../backend/ddl/postgres.ts'
import type { Introspector } from '../backend/introspector.ts'
import { compare, plan } from '../backend/planner.ts'
import type { Schema, Table } from '../backend/schema/model.ts'

/**
 * 「受管范围」与「受管种类」的回归 —— 两条都曾把「管这一张」放大成「管这一类」。
 *
 * 这里的用例全部来自真库实测（`wt_grm_bridge_test`，59 张模型表 / 150 张库表），
 * 形状是当时真的发生过的，不是假想。
 */

const table = (name: string, columns: Array<[string, string]>, extra: Partial<Table> = {}): Table => ({
  name,
  columns: columns.map(([column, type], index) => ({
    name: column,
    type,
    nullable: true,
    length: undefined,
    default: undefined,
    autoIncrement: false,
    ordinal: index + 1,
    comment: undefined,
  })),
  constraints: [],
  indexes: [],
  indexesManaged: false,
  ...extra,
})

const introspectorOf = (schema: Schema): Introspector => ({
  dialect: 'postgres',
  async introspect() {
    return schema
  },
})

const ddl = new PostgresDdlGenerator()

describe('受管范围：全名不是前缀（真库实测的 8 条误删表）', () => {
  /**
   * 形状取自本仓：模型声明 `iot_device`，而 `iot_device_data` / `iot_device_command` /
   * `iot_device_event` / `iot_device_protocol` / `iot_device_thing_model` 是历史迁移链
   * 建的表，模型里**没有**它们。
   *
   * 上一版把全名也走 `startsWith`，于是这 5 张被静默纳入受管 → 目标态里没有 →
   * differ 判「库多出这些表」→ `destructive: 'allow'` 时 5 条 `drop table`。
   */
  const actual: Schema = {
    tables: [
      table('iot_device', [['id', 'bigint']]),
      table('iot_device_data', [['id', 'bigint']]),
      table('iot_device_command', [['id', 'bigint']]),
      table('iot_device_event', [['id', 'bigint']]),
      table('iot_device_protocol', [['id', 'bigint']]),
      table('iot_device_thing_model', [['id', 'bigint']]),
    ],
  }
  const target: Schema = { tables: [table('iot_device', [['id', 'bigint']])] }

  test('模型声明的 iot_device 不会把 iot_device_* 一起卷进来', async () => {
    const result = await compare({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['iot_device'] },
    })
    // 一条差异都不该有：范围外的表既不 drop 也不 alter
    expect(result.diff.changes).toEqual([])
    expect(result.diff.destructive).toEqual([])
    expect([...result.ignored].sort()).toEqual([
      'iot_device_command',
      'iot_device_data',
      'iot_device_event',
      'iot_device_protocol',
      'iot_device_thing_model',
    ])
  })

  test("destructive: 'allow' 也不会产出 drop table", async () => {
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['iot_device'] },
      destructive: 'allow',
    })
    expect(result.statements).toEqual([])
  })

  test('前缀仍可按需开启（运行期动态表）', async () => {
    const result = await compare({
      introspector: introspectorOf({
        tables: [
          table('runtime_crud_orders', [['id', 'bigint']]),
          table('iot_device', [['id', 'bigint']]),
        ],
      }),
      // 目标态也有 iot_device —— 于是唯一的差异来自被前缀纳入的 runtime_crud_orders
      targetSchema: async () => ({ tables: [table('iot_device', [['id', 'bigint']])] }),
      ddl,
      managed: { tables: ['iot_device'], prefixes: ['runtime_crud_'] },
    })
    expect(result.diff.destructive).toHaveLength(1)
    expect(result.diff.destructive[0]).toMatchObject({ kind: 'DROP_TABLE', table: 'runtime_crud_orders' })
  })
})

describe('受管约束种类：模型表达不了的种类不算差异', () => {
  /**
   * 形状取自真库：59 张受管表上 16 个外键、4 个唯一约束、13 个 CHECK，
   * 而 ts-grm 的模型只有 `primary: true` 一个约束声明位。
   *
   * 不写 `managedConstraintKinds` 时 differ 把这些全部判成「模型要求删除」——
   * 混进自动迁移就是拆线上外键。
   */
  const fk: Table['constraints'][number] = {
    kind: 'FOREIGN_KEY',
    name: 'iot_operation_device_node_id_fkey',
    columns: ['device_node_id'],
    referencedTable: 'iot_node',
    referencedColumns: ['id'],
    onDelete: 'NO_ACTION',
    deferrable: false,
    cascade: 'NONE',
    implicit: undefined,
  }
  const unique: Table['constraints'][number] = {
    kind: 'UNIQUE',
    name: 'uk_notice_scope',
    columns: ['notice_id', 'scope_type', 'scope_id'],
    implicit: undefined,
  }

  test('目标态只声明主键 → 库里的外键与唯一约束不产生 DROP', async () => {
    const actual: Schema = {
      tables: [
        table('iot_operation', [['id', 'bigint'], ['device_node_id', 'bigint']], {
          constraints: [fk, unique],
        }),
      ],
    }
    const target: Schema = {
      tables: [
        table('iot_operation', [['id', 'bigint'], ['device_node_id', 'bigint']], {
          constraints: [{ kind: 'PRIMARY_KEY', name: undefined, columns: ['id'], implicit: undefined }],
          managedConstraintKinds: ['PRIMARY_KEY'],
        }),
      ],
    }
    const result = await compare({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['iot_operation'] },
    })
    // 主键：库里没有、目标有 → 一条 ADD（真差异，必须报）
    // 外键 / 唯一：模型表达不了 → 一条都不该有
    expect(result.diff.changes).toHaveLength(1)
    const alter = result.diff.changes[0]!
    expect(alter.kind).toBe('ALTER_TABLE')
    if (alter.kind !== 'ALTER_TABLE') throw new Error('unreachable')
    expect(alter.constraints).toHaveLength(1)
    expect(alter.constraints[0]).toMatchObject({ kind: 'ADD_CONSTRAINT' })
  })

  test('主键不一致仍然要报（真漂移不能放过）', async () => {
    // 真库实测：iot_connection_collection_state 模型 [device_node_id] / 库 [connection_id, device_node_id]
    const actual: Schema = {
      tables: [
        table(
          'iot_connection_collection_state',
          [['device_node_id', 'bigint'], ['connection_id', 'bigint']],
          {
            constraints: [
              {
                kind: 'PRIMARY_KEY',
                name: 'iot_connection_collection_state_pkey',
                columns: ['connection_id', 'device_node_id'],
                implicit: undefined,
              },
            ],
          },
        ),
      ],
    }
    const target: Schema = {
      tables: [
        table('iot_connection_collection_state', [['device_node_id', 'bigint'], ['connection_id', 'bigint']], {
          constraints: [
            { kind: 'PRIMARY_KEY', name: undefined, columns: ['device_node_id'], implicit: undefined },
          ],
          managedConstraintKinds: ['PRIMARY_KEY'],
        }),
      ],
    }
    const result = await compare({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['iot_connection_collection_state'] },
    })
    expect(result.diff.destructive).toHaveLength(1)
    expect(result.diff.destructive[0]).toMatchObject({
      kind: 'DROP_CONSTRAINT',
      table: 'iot_connection_collection_state',
    })
  })

  test("destructive: 'omit' 把主键的 DROP 与 ADD 成对摘掉（留下 ADD 会必然失败）", async () => {
    const actual: Schema = {
      tables: [
        table(
          't',
          [['a', 'bigint'], ['b', 'bigint']],
          {
            constraints: [
              { kind: 'PRIMARY_KEY', name: 't_pkey', columns: ['a', 'b'], implicit: undefined },
            ],
          },
        ),
      ],
    }
    const target: Schema = {
      tables: [
        table('t', [['a', 'bigint'], ['b', 'bigint']], {
          constraints: [{ kind: 'PRIMARY_KEY', name: undefined, columns: ['a'], implicit: undefined }],
          managedConstraintKinds: ['PRIMARY_KEY'],
        }),
      ],
    }
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['t'] },
      destructive: 'omit',
    })
    // 只摘 DROP 会留下 `add constraint ... primary key (a)`，而旧主键还在 →
    // PG 报 multiple primary keys，整份迁移回滚。所以必须成对摘。
    expect(result.statements).toEqual([])
    expect(result.withheld).toHaveLength(1)
    expect(result.withheld[0]).toMatchObject({ kind: 'DROP_CONSTRAINT' })
  })
})

describe('结构性表：只比列，不生成结构 DDL', () => {
  /**
   * 真库实测：`iot_aggregate_telemetry` 是 `partition by range (sampled_at)` 的
   * 声明式分区表（`relkind = 'p'`），还有个 `_202611` 子分区。
   *
   * introspector 不能把它从结果里剔除（剔除后 differ 会生成 create table），
   * 所以拦截责任在规划器的 `structuralTables`。
   */
  const actual: Schema = {
    tables: [
      table('iot_aggregate_telemetry', [['id', 'uuid'], ['sampled_at', 'timestamptz'], ['value', 'jsonb']], {
        constraints: [
          { kind: 'PRIMARY_KEY', name: 'p_pkey', columns: ['sampled_at', 'id'], implicit: undefined },
        ],
      }),
    ],
  }

  test('缺列时只出 add column，不出 CREATE/DROP TABLE 也不改主键', async () => {
    const target: Schema = {
      tables: [
        table('iot_aggregate_telemetry', [['id', 'uuid'], ['sampled_at', 'timestamptz'], ['value', 'jsonb'], ['quality', 'text']], {
          constraints: [{ kind: 'PRIMARY_KEY', name: undefined, columns: ['id'], implicit: undefined }],
          managedConstraintKinds: ['PRIMARY_KEY'],
        }),
      ],
    }
    const result = await plan({
      introspector: introspectorOf(actual),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['iot_aggregate_telemetry'] },
      structuralTables: ['iot_aggregate_telemetry'],
    })
    expect(result.statements).toHaveLength(1)
    expect(result.statements[0]).toContain('add column')
    expect(result.statements[0]).toContain('"quality"')
    // 主键差异被摘掉（分区键归迁移链），且不会被判成破坏性
    expect(result.withheld).toEqual([])
  })

  test("结构性表的列级 DROP_COLUMN 在 'omit' 下必须被摘掉（曾漏过）", async () => {
    // 回归：`suppressStructural` 上一版把结构性表的**所有**破坏性条目整表过滤掉，
    // 于是 `omitDestructive` 在集合里找不到它们，`drop column` 原样进了生成物：
    //   alter table "iot_aggregate_telemetry" drop column "tenant_id"
    // 而 `destructive: 'omit'` 的唯一承诺就是「不写删列」。
    const withExtra: Schema = {
      tables: [
        table('iot_aggregate_telemetry', [
          ['id', 'uuid'],
          ['sampled_at', 'timestamptz'],
          ['tenant_id', 'bigint'],
        ]),
      ],
    }
    const target: Schema = {
      tables: [table('iot_aggregate_telemetry', [['id', 'uuid'], ['sampled_at', 'timestamptz']])],
    }
    const result = await plan({
      introspector: introspectorOf(withExtra),
      targetSchema: async () => target,
      ddl,
      managed: { tables: ['iot_aggregate_telemetry'] },
      structuralTables: ['iot_aggregate_telemetry'],
      destructive: 'omit',
    })
    expect(result.statements.some((s) => s.includes('drop column'))).toBe(false)
    expect(result.withheld).toHaveLength(1)
    expect(result.withheld[0]).toMatchObject({
      kind: 'DROP_COLUMN',
      table: 'iot_aggregate_telemetry',
      column: 'tenant_id',
    })
  })
})
