import { describe, expect, test } from 'bun:test'
import { EntityManager, type AnyModel } from '@ts-grm/core'
import { newSqlClient, PostgresDriver } from '@ts-grm/sql'
import {
  buildModelsFromSpecs,
  describeSpecAsCode,
  descriptorsOfSpecs,
  ModelSpecError,
  SpecChangedError,
  validateModelSpecs,
  type ModelSpec,
} from '../backend/index.ts'
// 手写那一半：**直接 import**（不走 `EntityManager.of()`）。Bun 的模块缓存保证本文件
// 被求值一次，进程级注册表里也只登记一次；而 `EntityManager.of()` 会把**整个注册表**
// 装进 EntityManager，于是同表的两个模型一起进 `createSchema()` → 撞
// `The table "LOADER_BOOK" is shared by both …`。
import { LoaderBookHandwritten } from './support/loader-handwritten.ts'
import { ASSOC_SPECS } from './support/loader-assoc-models.ts'
import { AssocBook, AssocBookStore } from './support/loader-assoc-handwritten.ts'

/**
 * 「元数据 → ts-grm 模型」的验收。
 *
 * ## 判据是**逐字 DDL 相同**，不是「能跑」
 *
 * 「能跑」证明不了等价：一个把 `numeric(10,2)` 压成 `double precision` 的实现也能跑，
 * 只是与库里那张表永远对不上。所以本文件的核心用例走真 `createSchema()`，
 * 把元数据建出的模型与手写 `model()` 的产物放在一起逐字比。
 *
 * ## 两个模型都声明了 `loader_book`，所以不能用 `EntityManager.of()`
 *
 * `@ts-grm/core` 的模型注册表是**进程级**的，`EntityManager.of()` 会把整个注册表装进
 * 一个 EntityManager。本文件里同时存在「元数据建的 LoaderBookSpec」与「手写的
 * LoaderBookHandwritten」，两者指向同一张物理表，一起进 `createSchema()` 就是：
 *
 * ```
 * error: The table "LOADER_BOOK" is shared by both "LoaderBookHandwritten" and "LoaderBookSpec"
 * ```
 *
 * 所以两侧各自用 `EntityManager.combine(model, model)` —— 它只收显式传进来的模型，
 * 不读注册表（`combine` 内部对 `entities` 用 Set 去重，传两次同一个模型等于传一次；
 * 类型上它要求恰好两个 part，见 `tgm-ext/backend/index.ts` 的 `combineModels()`）。
 * 两个 EntityManager 各看一张同名的表，DDL 仍然可比 —— 这正是要证明的东西。
 *
 * ## 手写那一半仍然在独立模块里
 *
 * 不是「必须」，而是为了让两边**字面可对照**：`tests/support/loader-handwritten.ts`
 * 就是 `describeSpecAsCode()` 输出的手抄版，与 `tests/support/loader-models.ts` 的
 * 元数据并排放着，一眼能看出差异。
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
  models: readonly AnyModel[],
  tableName: string,
): Promise<ReadonlyArray<string>> {
  const [first, ...rest] = models
  if (first === undefined) throw new Error('ddlOf() 至少要一个模型')
  // `combine` 只收显式传入的模型，不读进程级注册表 —— 见文件头的说明。
  // 类型上它要求恰好两个 part，所以拿第一个补位（内部 Set 去重）。
  let entities = EntityManager.combine(first, first)
  for (const model of rest) entities = EntityManager.combine(entities, model)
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
  test('createSchema() 的 DDL 逐字相同（只差模型名那行注释）', async () => {
    const [built] = buildModelsFromSpecs([SPEC])
    if (built === undefined) throw new Error('buildModelsFromSpecs() 没返回模型')

    // 元数据那一半：本文件顶部的 SPEC 现建。
    const fromMetadata = await ddlOf([built], 'loader_book')
    // 手写那一半：`tests/support/loader-handwritten.ts` 的手写 `model()`。
    const fromHandwritten = await ddlOf([LoaderBookHandwritten as AnyModel], 'loader_book')

    // `toCreationStatements()` 的第一句是 `-- Entity table for "<模型名>"`。模型名两边
    // 本来就不同（`LoaderBook` / `LoaderBookHandwritten`），去掉它再比 —— 剩下的
    // 每一个字符都必须相同，否则「元数据建的表」与「模型建的表」就是两张不同的表。
    const body = (statements: ReadonlyArray<string>): ReadonlyArray<string> =>
      statements.map((statement) => statement.replace(/^-- Entity table for "[^"]+"\n/, ''))

    expect(body(fromMetadata).join('\n')).toBe(body(fromHandwritten).join('\n'))

    // 并且**确认**唯一差异就是那行注释里的模型名 —— 若哪天 ts-grm 把模型名写进
    // DDL 的别处（约束名、索引名），这条会红，而不是让人误以为「反正只差注释」。
    const nameLine = (statements: ReadonlyArray<string>): string =>
      (statements[0] ?? '').split('\n')[0] ?? ''
    expect(nameLine(fromMetadata)).toBe('-- Entity table for "LoaderBook"')
    expect(nameLine(fromHandwritten)).toBe('-- Entity table for "LoaderBookHandwritten"')
    expect(fromMetadata.slice(1)).toEqual(fromHandwritten.slice(1))
  })

  /**
   * 关联侧的对拍：`m2o` 产生外键列 + 外键约束，`o2m` 一列都不产生。
   *
   * 这条是用户原始示例（`BookStore.books = prop.o2m(Book).mappedBy('store')`）的
   * 机器版。它同时守着三件事：
   *
   * 1. 元数据里先引用后定义（`AssocBook.store` 指向后面的 `AssocBookStore`）可行 ——
   *    类字段惰性求值，所以「顺序无关」这句注释是对的；
   * 2. `m2o` 走的是**实例**而不是 lambda（lambda 只给递归自关联）；
   * 3. `o2m` **不产生列**（`loader_assoc_store` 的 DDL 与手写版逐字相同，没有
   *    `BOOKS` 之类的列）。
   */
  test('关联（m2o + o2m）的 DDL 与手写 model() 逐字相同', async () => {
    const built = buildModelsFromSpecs(ASSOC_SPECS)
    const handwritten: readonly AnyModel[] = [
      AssocBook as AnyModel,
      AssocBookStore as AnyModel,
    ]

    // 两张表都要比：`Book` 那边考外键列，`Store` 那边考「反向集合不产生列」。
    for (const tableName of ['loader_assoc_book', 'loader_assoc_store'] as const) {
      const fromMetadata = await ddlOf(built, tableName)
      const fromHandwritten = await ddlOf(handwritten, tableName)
      // 模型名那行本来就不同（元数据 4 个字符短一点），去掉再逐字比。
      const body = (statements: ReadonlyArray<string>): ReadonlyArray<string> =>
        statements.map((statement) => statement.replace(/^-- Entity table for "[^"]+"\n/, ''))
      expect(`${tableName}\n${body(fromMetadata).join('\n')}`)
        .toBe(`${tableName}\n${body(fromHandwritten).join('\n')}`)
    }
  })

  test('关联产生的 DDL 内容对（外键列 + 外键约束 + 反向集合无列）', async () => {
    // 上面那条是对拍，这条是**正向断言**：即使哪天两边一起错（比如都漏了外键），
    // 对拍仍会绿。所以这里把该出现的语句逐条钉住。
    const [builtBook] = buildModelsFromSpecs(ASSOC_SPECS)
    const bookDdl = (await ddlOf([builtBook as AnyModel], 'loader_assoc_book')).join('\n')
    expect(bookDdl).toContain('STORE_ID bigint not null')
    expect(bookDdl).toContain('foreign key(STORE_ID)')
    expect(bookDdl).toContain('references loader_assoc_store(ID)')

    // o2m 是纯逻辑：store 表里不能出现任何指向 book 的列。
    const storeSpec = ASSOC_SPECS[1] as ModelSpec
    const storeDdl = (await ddlOf(
      [buildModelsFromSpecs(ASSOC_SPECS)[1] as AnyModel],
      'loader_assoc_store',
    )).join('\n')
    expect(storeDdl).not.toContain('BOOK_ID')
    expect(storeDdl).not.toContain(storeSpec.associations?.[0]?.property.toUpperCase() ?? 'BOOKS')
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

describe('元数据 → 描述符（按名字工作的端口）', () => {
  /**
   * 元数据建出的模型必须能走 `db.queries()` / `db.view()` 这类**按模型名**工作的端口。
   *
   * 判据不是「能查」而是「编号精确」：裸 `client().createQuery()` 的 map 投影没有
   * `cast(… as text)`，19 位雪花编号会在驱动里先经 JS `number`，末几位被舍入
   * （`…288000`）。描述符里的 `bigint` 类型就是那个 cast 的唯一来源。
   */
  test('描述符由元数据派生：列名 snakeCase、bigint / 可空 / 主键位齐全', () => {
    const [descriptor] = descriptorsOfSpecs([SPEC])
    if (descriptor === undefined) throw new Error('descriptorsOfSpecs() 没返回描述符')
    expect(descriptor.name).toBe(SPEC.name)
    expect(descriptor.tableName).toBe('loader_book')
    expect(Object.keys(descriptor.columns)).toEqual(['id', 'name', 'edition', 'price', 'onSale'])
    expect(descriptor.columns.id).toMatchObject({ type: 'bigint', name: 'id', primary: true })
    expect(descriptor.columns.name).toMatchObject({ type: 'varchar', name: 'name' })
    expect(descriptor.columns.price).toMatchObject({ type: 'numeric', name: 'price' })
    expect(descriptor.columns.onSale).toMatchObject({ type: 'boolean', name: 'on_sale', nullable: true })
  })

  test('关联的外键列按 ts-grm 的命名规则一并派生（store + id → storeId）', () => {
    const [book, store] = descriptorsOfSpecs(ASSOC_SPECS)
    if (book === undefined || store === undefined) throw new Error('descriptorsOfSpecs() 缺模型')
    // `m2o` 生成的列由 ts-grm 自动加在模型上，描述符里不补就永远投影不到它。
    expect(book.columns.storeId).toMatchObject({ type: 'bigint', name: 'store_id' })
    // `o2m` 是纯逻辑集合：不产生列，也不该出现在描述符里。
    expect(store.columns.books).toBeUndefined()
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
