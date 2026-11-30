import { describe, expect, test } from 'bun:test'
import { EntityManager } from '@ts-grm/core'
import { newSqlClient, PostgresDriver } from '@ts-grm/sql'
import {
  genDDL,
  mergeSchemas,
  metadataToSchema,
  PostgresDdlGenerator,
  tableDefsToSchema,
  type MetadataTable,
} from '../backend/index.ts'

/**
 * 「手写 `model()`」与「表元数据」两条路必须产出**逐字相同**的 DDL。
 *
 * 这是 `genDDL(tableMetadata)` 存在的全部理由：如果两条路能差一个字符，那
 * 「元数据建的表」与「模型建的表」就是两张不同的表，而差异只会在真库上以
 * `column does not exist` 或一次多余的 `alter` 显形。
 *
 * ## 为什么用真 `createSchema()` 而不是手写期望字符串
 *
 * 手写期望只能证明「我今天写的是这个」，证明不了「ts-grm 今天是这个」。本用例的
 * 上半部分真的走一遍 `EntityManager.of()` + `createSchema()`，所以 ts-grm 换版本
 * 改了类型映射（比如哪天 `prop.str(50)` 真的给出 `varchar(50)`）时，这条会在**同一处**红，
 * 而不是让人对着两份 DDL 找差。
 *
 * ## 为什么元数据这一侧是手写的
 *
 * 因为它要证明的正是「**人按 DDL 直觉写的东西**与模型产物一致」。若元数据也由
 * `createSchema()` 生成，这条用例就退化成 `x == x`。
 */
const METADATA_BOOK: MetadataTable = {
  name: 'parity_book',
  columns: [
    { name: 'id', type: 'bigint', primary: true },
    { name: 'name', type: 'text' },
    { name: 'edition', type: 'integer' },
    { name: 'price', type: 'numeric(10, 2)' },
    { name: 'on_sale', type: 'boolean', nullable: true },
  ],
}

async function handWrittenDdl(): Promise<ReadonlyArray<string>> {
  // `baseDir` 要指到模型文件所在目录，路径相对它解析。
  const entities = EntityManager.of(`${import.meta.dir}/support`, './parity-models.ts')
  const client = newSqlClient(new PostgresDriver(null as never) as never, {
    entityManager: entities,
  } as never)
  // 结构在运行期才知道（上游公开类型只有 SQL 字符串），读内部字段是本包唯一的
  // 适配点 —— 与生产路径 `vendor/ts-grm.ts` 的 `createSchema()` 同一处理方式。
  const created = (await client.createSchema()) as unknown as {
    readonly tableDefs: ReadonlyArray<Parameters<typeof tableDefsToSchema>[0][number]>
  }
  const driver = (client as unknown as { readonly driver: Parameters<typeof tableDefsToSchema>[1] })
    .driver
  const all = tableDefsToSchema(created.tableDefs, driver, {
    dialect: 'postgres',
    columnDefaultsManaged: false,
  })
  // 进程级注册表里可能有别的用例建的模型；只取本用例那张表。
  const only = all.tables.filter((table) => table.name === 'parity_book')
  expect(only).toHaveLength(1)
  return new PostgresDdlGenerator().createStatements({ tables: only })
}

describe('表元数据 → DDL（与手写 model() 对拍）', () => {
  test('createSchema() 的 DDL 与 genDDL(元数据) 逐字相同', async () => {
    const fromModel = await handWrittenDdl()
    const fromMetadata = genDDL([METADATA_BOOK])
    expect(fromMetadata).toEqual(fromModel)
    // 断言里带上原文：失败时要能一眼看出差在哪一句，而不是只看到「数组不等」。
    expect(fromMetadata.join('\n')).toBe(fromModel.join('\n'))
  })

  test('列类型原样透传（元数据不做类型翻译）', () => {
    const schema = metadataToSchema([METADATA_BOOK])
    const table = schema.tables[0]!
    expect(table.columns.map((column) => `${column.name}:${column.type}:${column.nullable}`)).toEqual([
      'id:bigint:false',
      'name:text:false',
      'edition:integer:false',
      'price:numeric(10, 2):false',
      'on_sale:boolean:true',
    ])
  })
})

describe('表元数据的边界', () => {
  test('复合主键可表达（model() 不可）', () => {
    const statements = genDDL([
      {
        name: 'role_menu_mapping',
        columns: [
          { name: 'role_id', type: 'bigint', primary: true },
          { name: 'menu_id', type: 'bigint', primary: true },
        ],
      },
    ])
    expect(statements.join('\n')).toContain('primary key ("role_id", "menu_id")')
  })

  test('主键列集合与 unique 相同 → 抛错（会建出冗余唯一索引）', () => {
    expect(() =>
      genDDL([
        {
          name: 't',
          columns: [{ name: 'id', type: 'bigint', primary: true }],
          uniques: [['id']],
        },
      ]),
    ).toThrow(/与主键列集合相同/)
  })

  test('索引引用不存在的列 → 抛错（DDL 必定失败，早点说）', () => {
    expect(() =>
      genDDL([
        {
          name: 't',
          columns: [{ name: 'id', type: 'bigint', primary: true }],
          indexes: [{ name: 'idx_t_missing', columns: ['missing'] }],
        },
      ]),
    ).toThrow(/不存在的列 missing/)
  })

  test('省略 default = 不管理（不生成 default 子句）', () => {
    const [sql] = genDDL([{ name: 't', columns: [{ name: 'id', type: 'bigint', primary: true }] }])
    expect(sql).not.toContain('default')
  })

  test('给 default 就写进 DDL', () => {
    const [sql] = genDDL([
      {
        name: 't',
        columns: [
          { name: 'id', type: 'bigint', primary: true },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
        ],
      },
    ])
    expect(sql).toContain('"created_at" timestamptz not null default now()')
  })

  test('空清单 → 空语句（不生成一条空迁移）', () => {
    expect(genDDL([])).toEqual([])
  })
})

describe('mergeSchemas：两个来源不许撞表', () => {
  test('表名重复时抛错并点名两个来源', () => {
    const a = metadataToSchema([{ name: 't', columns: [{ name: 'id', type: 'bigint' }] }])
    const b = metadataToSchema([{ name: 't', columns: [{ name: 'id', type: 'bigint' }] }])
    expect(() =>
      mergeSchemas([
        { label: 'createSchema()', schema: a },
        { label: 'descriptorsToSchema()', schema: b },
      ]),
    ).toThrow(/出现了两次（createSchema\(\) 与 descriptorsToSchema\(\)）/)
  })

  test('不重复时按顺序拼接', () => {
    const a = metadataToSchema([{ name: 'a', columns: [{ name: 'id', type: 'bigint' }] }])
    const b = metadataToSchema([{ name: 'b', columns: [{ name: 'id', type: 'bigint' }] }])
    expect(
      mergeSchemas([
        { label: 'a', schema: a },
        { label: 'b', schema: b },
      ]).tables.map((table) => table.name),
    ).toEqual(['a', 'b'])
  })
})
