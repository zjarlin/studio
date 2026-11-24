import { describe, expect, test } from 'bun:test'
import initSqlJs from 'sql.js'
import {
  Db,
  descriptorOfModelNamed,
  modelOfDescriptor,
  namingOverridesOfDescriptors,
  registerDescriptors,
  useModelDescriptors,
  ownedDescriptorCount,
  type ModelDescriptor,
} from '../backend/index.ts'
import { openSqlJs } from './support/harness.ts'
import { SYSTEM_POST_PROBE_DESCRIPTOR } from './support/models.ts'

/**
 * 按 **owner** 登记描述符（`db.useDescriptors()`）的验收。
 *
 * ## 为什么这条入口必须存在
 *
 * 低代码动态表的表名与列名来自 `runtime_resource.definition`，**运行期才有**。
 * 而 `registerDescriptors()` 是模块级 `Map`、只进不出：资源编码被删掉之后那份表名
 * 会永远留在登记表里，于是「同编码、新表名」的登记会被静默按旧表查（不报错，
 * 只是打到一张已经不存在的表）。{@link Db.useDescriptors} 补的是「谁登记的」：
 * 同 owner 再登记是替换、卸载整组摘除。
 *
 * 与 `Db.registerModels(owner, models)` 是**同一套语义**，差值只有「建不建模型」——
 * 动态表不建，理由见 `backend/model.ts` 的 `useModelDescriptors()` 注释
 * （`@ts-grm/core` 的 `ALL_MODEL_MAP` 是模块级 Map，重名直接抛）。
 *
 * ## 本文件守的五件事
 *
 * 1. **登记之后立即可用**：`descriptorOfModelNamed()` 查得到，且 `db.pages()` /
 *    `db.selects()` / `db.inserts()` 都认它（它们只读描述符）。
 * 2. **同 owner 再登记是替换**：改了列集合之后查的是新列，旧列不再存在。
 * 3. **卸载整组摘除**：disposer 之后 `descriptorOfModelNamed()` 回 `undefined`。
 * 4. **旧 disposer 不会摘掉新登记**：编辑器改一轮列就重新登记一次，而旧那轮的
 *    disposer 可能这时才被调到（插件卸载顺序与登记顺序无关）。
 * 5. **两个 owner 互不干扰**：一个的资源编码被删掉，另一个的表还在。
 */
describe('按 owner 登记运行期描述符', () => {
  test('同 owner 再登记是替换，卸载整组摘除，旧 disposer 不摘新登记', () => {
    const v1: ModelDescriptor = {
      name: 'OwnerProbeA',
      tableName: 'owner_probe_a',
      columns: {
        id: { type: 'bigint', name: 'id', primary: true },
        label: { type: 'varchar', name: 'label', nullable: true },
      },
    }
    // 改了一列（`label` → `title`）：列集合变了，表名不变 —— 编辑器里最常见的一次改动。
    const v2: ModelDescriptor = {
      name: 'OwnerProbeA',
      tableName: 'owner_probe_a',
      columns: {
        id: { type: 'bigint', name: 'id', primary: true },
        title: { type: 'varchar', name: 'title', nullable: true },
      },
    }
    const other: ModelDescriptor = {
      name: 'OwnerProbeB',
      tableName: 'owner_probe_b',
      columns: { id: { type: 'bigint', name: 'id', primary: true } },
    }

    // 基线：两个名字都不在（`ownedDescriptorCount()` 只数运行期那份）。
    expect(descriptorOfModelNamed('OwnerProbeA')).toBeUndefined()
    const baseline = ownedDescriptorCount()

    const disposeFirst = useModelDescriptors('owner-a', [v1])
    useModelDescriptors('owner-b', [other])
    expect(ownedDescriptorCount()).toBe(baseline + 2)
    expect(descriptorOfModelNamed('OwnerProbeA')?.columns.label).toBeDefined()
    expect(descriptorOfModelNamed('OwnerProbeB')?.tableName).toBe('owner_probe_b')

    // 1) 替换：同 owner 重新登记一份，列集合换成新的，数量不涨。
    const disposeSecond = useModelDescriptors('owner-a', [v2])
    expect(ownedDescriptorCount()).toBe(baseline + 2)
    expect(descriptorOfModelNamed('OwnerProbeA')?.columns.label).toBeUndefined()
    expect(descriptorOfModelNamed('OwnerProbeA')?.columns.title).toBeDefined()

    // 2) 旧那轮的 disposer 这时才被调到：**不能**把新登记摘掉。
    //    按 owner 名删就会踩这条 —— 症状是「改完列再保存，下一次请求报没有对应的描述符」。
    disposeFirst()
    expect(descriptorOfModelNamed('OwnerProbeA')?.columns.title).toBeDefined()

    // 3) 新一轮的 disposer 才真的摘（同一个函数重复调用也幂等）。
    disposeSecond()
    disposeSecond()
    expect(descriptorOfModelNamed('OwnerProbeA')).toBeUndefined()
    // 另一个 owner 不受影响。
    expect(descriptorOfModelNamed('OwnerProbeB')?.tableName).toBe('owner_probe_b')
    expect(ownedDescriptorCount()).toBe(baseline + 1)
  })

  test('运行期登记的表：pages / selects / inserts 都认（它们只读描述符）', async () => {
    const SQL = await initSqlJs()
    const opened = await openSqlJs(SQL as never, undefined, namingOverridesOfDescriptors([]))
    const db: Db = opened.db
    try {
      /**
       * **无主键**的描述符，且三列里有一列是 `numeric`。
       *
       * 两件事一起验：
       * - 无主键 → `modelOfDescriptor()` 会抛（`ts-grm` 的 `model()` 要 `idKey`），
       *   所以这条表**只能**走「只登记描述符」的路径 —— 正是低代码动态表的形状；
       * - `numeric` → `basePropOf()` 显式拒绝（`prop.num()` 要精度位，描述符里没有），
       *   而它仍然读得动（投影不必 cast），所以 `numeric` 这个类型位是
       *   「描述符层认、模型层拒」的一条真实组合。
       */
      const RUNTIME: ModelDescriptor = {
        name: 'RuntimeOwnerProbe',
        tableName: 'runtime_owner_probe',
        columns: {
          code: { type: 'varchar', name: 'code' },
          label: { type: 'varchar', name: 'label', nullable: true },
          amount: { type: 'numeric', name: 'amount', nullable: true },
        },
      }
      /**
       * 两条「建不出模型」的路径都用**另起名字**的探针，不复用 {@link RUNTIME}。
       *
       * 这一点必须写下来：`modelOfDescriptor()` 是**先登记描述符、再建模型**
       * （见那里的注释 —— 复合主键表建不出模型，但它的删除 / 级联清表仍要描述符）。
       * 所以「建模型失败」并**不会**让描述符从静态登记表里消失，拿同一个名字做
       * 「摘掉之后查不到」的断言会永远失败。本仓的行为是对的，是断言作者容易想错。
       */
      const noPrimary: ModelDescriptor = {
        name: 'RuntimeNoPrimaryProbe',
        tableName: 'runtime_no_primary_probe',
        columns: { code: { type: 'varchar', name: 'code' } },
      }
      expect(() => modelOfDescriptor(noPrimary)).toThrow(/没有主键列/)
      const numericOnly: ModelDescriptor = {
        name: 'RuntimeNumericProbe',
        tableName: 'runtime_numeric_probe',
        columns: {
          id: { type: 'bigint', name: 'id', primary: true },
          amount: { type: 'numeric', name: 'amount', nullable: true },
        },
      }
      // 建模型这一步就拒（不是等到第一次实例化才在 `new` 的堆栈里冒出来）。
      expect(() => modelOfDescriptor(numericOnly)).toThrow(/属性 amount 是 numeric/)

      const dispose = db.useDescriptors('runtime-crud-tests', [RUNTIME])
      // `db.transaction()` 对零模型显式抛错，所以夹具注册一个静态模型。
      db.registerModels('runtime-owner-tests', [modelOfDescriptor(SYSTEM_POST_PROBE_DESCRIPTOR)])
      await db.ready()
      await db.connection().query(
        'create table runtime_owner_probe (code text, label text, amount numeric)',
      )

      await db.inserts(RUNTIME.name).values([
        { code: 'a', label: 'Alpha', amount: '1.5' },
        { code: 'b', label: 'beta', amount: '2.5' },
      ])
      // `inserts()` 只读描述符：无主键表也能插。
      const page = await db.pages<{ readonly code: string }>(RUNTIME.name).page({
        properties: ['code', 'label'],
        filters: [{ kind: 'contains', property: 'label', value: 'a' }],
        orders: [{ property: 'code', direction: 'asc' }],
        limit: 10,
      })
      expect(page.rows.map((row) => row.code)).toEqual(['a', 'b'])
      expect(page.total).toBe('2')

      // `selects()` 同样只读描述符。
      expect(await db.selects<{ readonly label: string }>(RUNTIME.name, ['label'])
        .where({ code: 'a' })).toEqual([{ label: 'Alpha' }])

      // 摘掉之后三条端口都报「没有对应的描述符」—— 不是静默查旧表。
      dispose()
      expect(() => db.pages(RUNTIME.name)).toThrow(/没有对应的描述符/)
    } finally {
      await opened.dispose()
    }
  })
})
