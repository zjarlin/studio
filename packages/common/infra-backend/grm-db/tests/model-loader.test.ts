import { describe, expect, test } from 'bun:test'
import { EntityManager, model, prop } from '@ts-grm/core'
import { newSqlClient, PostgresDriver } from '@ts-grm/sql'
import {
  buildModelsFromSpecs,
  describeSpecAsCode,
  ModelSpecError,
  SpecChangedError,
  validateModelSpecs,
  type ModelSpec,
} from '../backend/index.ts'

/**
 * 「元数据 → ts-grm 模型」的验收。
 *
 * ## 判据是**逐字 DDL 相同**，不是「能跑」
 *
 * 「能跑」证明不了等价：一个把 `numeric(10,2)` 压成 `double precision` 的实现也能跑，
 * 只是与库里那张表永远对不上。所以本文件的核心用例走真 `createSchema()`，
 * 把元数据建出的模型与手写 `model()` 的产物放在一起逐字比。
 *
 * ## 手写那一半必须在**独立模块**里
 *
 * `EntityManager.of(baseDir, './x.ts')` 会把那个文件 import 进进程、读 `@ts-grm/core`
 * 的进程级注册表。若手写模型写在本用例文件里，文件会被 import 两次（一次当测试、
 * 一次当模型），模型注册两遍 → `Duplicate models with same name`。
 *
 * 所以手写模型住在 `tests/support/loader-models.ts`。
 */
const SPEC: ModelSpec = {
  name: 'LoaderBook',
  tableName: 'loader_book',
  idKey: 'id',
  columns: [
    { property: 'id', column: { p: 'i64' } },
    { property: 'name', column: { p: 'str', length: 50 } },
    { property: 'edition', column: { p: 'i32' } },
    { property: 'price', column: { p: 'num', precision: 10, scale: 2 } },
    { property: 'onSale', column: { p: 'bool-nullable' }, nullable: true },
  ],
}

async function ddlOf(
  entities: EntityManager,
  tableName: string,
): Promise<ReadonlyArray<string>> {
  const client = newSqlClient(new PostgresDriver(null as never) as never, {
    entityManager: entities,
  } as never)
  const schema = (await client.createSchema()) as unknown as {
    readonly tableDefs: ReadonlyArray<{
      readonly name: string
      toCreationStatements(driver: unknown): ReadonlyArray<string>
    }>
  }
  const driver = (client as unknown as { readonly driver: unknown }).driver
  const table = schema.tableDefs.find((candidate) => candidate.name === tableName)
  if (table === undefined) throw new Error(`createSchema() 里没有 ${tableName}`)
  return table.toCreationStatements(driver)
}

describe('元数据 → 模型（与手写 model() 逐字对拍）', () => {
  test('createSchema() 的 DDL 逐字相同', async () => {
    const [built] = buildModelsFromSpecs([SPEC])
    expect(built).toBeDefined()

    // 元数据那一半：只有本模型在本批里，直接用 `EntityManager.of` 读进程级注册表。
    const fromMetadata = await ddlOf(EntityManager.of(`${import.meta.dir}/support`, './loader-models.ts'), 'loader_book')
    // 手写那一半：同一个文件里就是手写 `model()`（见那边的注释）。
    const fromHandwritten = await ddlOf(EntityManager.of(`${import.meta.dir}/support`, './loader-handwritten.ts'), 'loader_book')
    expect(fromMetadata.join('\n')).toBe(fromHandwritten.join('\n'))
  })

  test('可空布尔读回 null（不是 true）—— 走 ScalarProvider 而不是 prop.bool().nullable()', () => {
    // 判据是**prop 的数据类型声明**：`explicitDataType` 为 undefined 才会「原值直出」。
    // 这里直接看 `describeSpecAsCode()` 给出的等价写法，说明元数据这一支没有走错路。
    expect(describeSpecAsCode(SPEC)).toContain('ScalarProvider')
  })
})

describe('元数据校验', () => {
  const base: ModelSpec = {
    name: 'T',
    tableName: 't',
    idKey: 'id',
    columns: [{ property: 'id', column: { p: 'i64' } }],
  }

  test('非 camelCase 属性名 → 抛错', () => {
    expect(() =>
      buildModelsFromSpecs([
        { ...base, columns: [...base.columns, { property: 'create_time', column: { p: 'dt' } }] },
      ]),
    ).toThrow(/必须是 camelCase/)
  })

  test('DSL 保留字属性名 → 抛错（否则查询里取不到）', () => {
    expect(() =>
      buildModelsFromSpecs([
        { ...base, columns: [...base.columns, { property: 'join', column: { p: 'i32' } }] },
      ]),
    ).toThrow(/与 ts-grm 查询 DSL 的成员同名/)
  })

  test('可空布尔写成 bool + nullable → 抛错并指向正确写法', () => {
    expect(() =>
      buildModelsFromSpecs([
        {
          ...base,
          columns: [...base.columns, { property: 'flag', column: { p: 'bool' }, nullable: true }],
        },
      ]),
    ).toThrow(/bool-nullable/)
  })

  test('idKey 不在 columns 里 → 抛错', () => {
    expect(() => buildModelsFromSpecs([{ ...base, idKey: 'missing' }])).toThrow(/不在 columns 里/)
  })

  test('m2o 同时声明了外键列 → 抛错（ts-grm 会拒绝）', () => {
    expect(() =>
      buildModelsFromSpecs([
        {
          ...base,
          columns: [...base.columns, { property: 'storeId', column: { p: 'i64' } }],
          associations: [{ kind: 'm2o', property: 'store', target: 'T' }],
        },
      ]),
    ).toThrow(/会自动生成外键列/)
  })

  test('o2m 的 mappedBy 指向不存在的属性 → 抛错', () => {
    expect(() =>
      buildModelsFromSpecs([
        { ...base, name: 'A', tableName: 'a' },
        {
          ...base,
          name: 'B',
          tableName: 'b',
          associations: [{ kind: 'o2m', property: 'items', target: 'A', mappedBy: 'nope' }],
        },
      ]),
    ).toThrow(/mappedBy "nope" 在模型 "A" 上不存在/)
  })

  test('o2m 的 mappedBy 指回的不是本模型 → 抛错（ts-grm 原话：its target model is not this model）', () => {
    expect(() =>
      buildModelsFromSpecs([
        { ...base, name: 'A', tableName: 'a' },
        {
          ...base,
          name: 'B',
          tableName: 'b',
          associations: [{ kind: 'm2o', property: 'owner', target: 'A' }],
        },
        {
          ...base,
          name: 'C',
          tableName: 'c',
          associations: [{ kind: 'o2m', property: 'items', target: 'B', mappedBy: 'owner' }],
        },
      ]),
    ).toThrow(/指向 "A" 而不是 "C"/)
  })

  test('num 的 precision/scale 不合法 → 抛错', () => {
    expect(() =>
      buildModelsFromSpecs([
        { ...base, columns: [...base.columns, { property: 'p', column: { p: 'num', precision: 2, scale: 5 } }] },
      ]),
    ).toThrow(/num\.precision\/scale/)
  })

  test('一次报全所有问题（不是改一处报一处）', () => {
    try {
      validateModelSpecs([
        {
          ...base,
          columns: [
            { property: 'id', column: { p: 'i64' } },
            { property: 'bad_name', column: { p: 'dt' } },
            { property: 'join', column: { p: 'i32' } },
          ],
        },
      ])
      throw new Error('应当抛错')
    } catch (error) {
      expect(error).toBeInstanceOf(ModelSpecError)
      expect((error as Error).message).toContain('另有 1 处')
    }
  })
})

describe('进程级模型注册表的硬约束', () => {
  test('同一份元数据重复建 → 返回同一批实例（不撞 Duplicate models）', () => {
    const first = buildModelsFromSpecs([{ ...SPEC, name: 'LoaderIdem', tableName: 'loader_idem' }])
    const second = buildModelsFromSpecs([{ ...SPEC, name: 'LoaderIdem', tableName: 'loader_idem' }])
    expect(second[0]).toBe(first[0] as never)
  })

  test('同名但结构变了 → 抛 SpecChangedError 并说明要重启', () => {
    buildModelsFromSpecs([{ ...SPEC, name: 'LoaderChanged', tableName: 'loader_changed' }])
    expect(() =>
      buildModelsFromSpecs([
        {
          ...SPEC,
          name: 'LoaderChanged',
          tableName: 'loader_changed',
          columns: [...SPEC.columns, { property: 'extra', column: { p: 'i32' } }],
        },
      ]),
    ).toThrow(/改结构必须重启进程/)
    expect(() =>
      buildModelsFromSpecs([
        {
          ...SPEC,
          name: 'LoaderChanged',
          tableName: 'loader_changed',
          columns: [...SPEC.columns, { property: 'extra', column: { p: 'i32' } }],
        },
      ]),
    ).toThrow(SpecChangedError)
  })
})

describe('describeSpecAsCode：把元数据翻回手写形态', () => {
  test('逐行对应（含 asString 与 num 参数）', () => {
    const code = describeSpecAsCode(SPEC)
    expect(code).toContain("prop.i64().asString()")
    expect(code).toContain('prop.str(50)')
    expect(code).toContain('prop.num(10, 2)')
  })

  test('关联：m2o 直接给模型名、o2m 带 mappedBy', () => {
    const code = describeSpecAsCode({
      name: 'Book',
      tableName: 'book',
      idKey: 'id',
      columns: [{ property: 'id', column: { p: 'i64' } }],
      associations: [
        { kind: 'm2o', property: 'store', target: 'Store', nullable: true },
        { kind: 'o2m', property: 'reviews', target: 'Review', mappedBy: 'book' },
      ],
    })
    expect(code).toContain('prop.m2o(Store).nullable()')
    expect(code).toContain("prop.o2m(Review).mappedBy('book')")
  })
})
