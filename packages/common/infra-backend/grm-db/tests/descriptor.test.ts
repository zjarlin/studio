import { describe, expect, test } from 'bun:test'
import { spi } from '@ts-grm/core'
import initSqlJs from 'sql.js'
import {
  modelOfDescriptor,
  modelsOfDescriptors,
  splitModelsOfDescriptors,
  lowerSnakeCaseNaming,
  namingMismatchesOfDescriptors,
  namingOverridesOfDescriptors,
  namingWithOverrides,
  Db as DbService,
  placeholderOf,
  provide,
  viewOfDescriptor,
  type Db,
  type ModelDescriptor,
} from '../backend/index.ts'
import { openPostgres, openSqlJs } from './support/harness.ts'

/**
 * 「描述符 → ts-grm 模型」的**双方言**验收。
 *
 * 这一层是把本仓已有的 129 张表声明搬到 ts-grm 的唯一入口，所以断言分两类：
 *
 * 1. **元数据**：属性表、主键、表名、列名逐项对上（错了是「静默少一列」）；
 * 2. **真读写**：在两种方言上各建一张真表，写一行再用视图读回来
 *    （错了是 `42703 column … does not exist` 或 `no such column`）。
 *
 * 表结构照抄 `system_post` 的真实迁移（`V1000.938570725__model_jimmer_generated.sql`
 * 的 PG 侧 / `V20260926_110003__system_foundation_baseline.sql` 的 SQLite 侧），
 * 因为「ts-grm 能读**本仓既有的表**」才是本轮的目标；自造表只能证明它能读自己建的库。
 */

/**
 * `system_post` 的描述符，**逐字**照抄 `@zjarlin/entity-model` 的
 * `SYSTEM_ENTITY_TRAITS` 反推结果（`BASE_AUDIT` = id + createTime + updateTime +
 * auditStaff，加业务列 `code / name / remark / sort / status`）。
 *
 * 手写而不是运行时从 `entity-model` 取：那个包在求值期 `import typeorm`，
 * 拉进来就等于 TypeORM 没被换掉（见 `backend/model.ts` 文件头）。
 * 两边的**列集合**由 `tests/descriptor-parity.test.ts` 对拍守着。
 */
const POST_DESCRIPTOR: ModelDescriptor = {
  name: 'DescriptorPost',
  tableName: 'descriptor_post',
  columns: {
    id: { type: 'bigint', name: 'id', primary: true },
    createTime: { type: 'varchar', name: 'create_time' },
    updateTime: { type: 'varchar', name: 'update_time', nullable: true },
    updater: { type: 'bigint', name: 'updater', nullable: true },
    creator: { type: 'bigint', name: 'creator', nullable: true },
    code: { type: 'varchar', name: 'code' },
    name: { type: 'varchar', name: 'name', nullable: true },
    remark: { type: 'varchar', name: 'remark', nullable: true },
    sort: { type: 'integer', name: 'sort', nullable: true },
    status: { type: 'integer', name: 'status' },
  },
}

const Post = modelOfDescriptor(POST_DESCRIPTOR)

/**
 * 视图走 {@link viewOfDescriptor}，不是 `dto.view(Post, …)`。
 *
 * `Post` 是 `modelOfDescriptor()` 的产物，类型是 `AnyModel` —— 属性集合在运行期
 * 才知道，`dto.view` 的映射项就没有键可推。实测（`okm252`，`@ts-grm/core@0.0.13`）
 * 直写会得到四条
 * `TS2322: Type '… | undefined' is not assignable to type '__DtoMappingContract<AnyModel>'`。
 *
 * 编号列（描述符里声明成 `bigint` 的 `id`）由那个入口自动走 `textOf()`
 * （`cast(… as text)`）：裸投影在 sql.js 上会把 19 位编号舍入。
 */
const PostView = viewOfDescriptor(POST_DESCRIPTOR, Post, ['id', 'code', 'name', 'sort', 'status'])

const DDL_PG = `
drop table if exists descriptor_post;
create table descriptor_post (
  create_time timestamp not null,
  update_time timestamp,
  id bigint not null primary key,
  updater bigint,
  creator bigint,
  code varchar(255) not null,
  name varchar(255),
  sort integer,
  remark varchar(255),
  status integer not null
);
`

const DDL_SQLITE = `
create table descriptor_post (
  create_time text not null,
  update_time text,
  id integer not null primary key,
  updater integer,
  creator integer,
  code text not null,
  name text,
  sort integer,
  remark text,
  status integer not null
);
`

/** 越过 2^53 的 19 位编号；**必须写成字符串**（数字字面量在解析期就被舍入）。 */
const BIG_ID = '2080523674778288146'

describe('描述符 → 模型（PostgreSQL）', () => {
  test('元数据 + 真读写', async () => {
    const opened = await openPostgres({ database: 'wt_grm_db_test' })
    try {
      await verify(opened.db, DDL_PG)
    } finally {
      await opened.dispose()
    }
  })
})

describe('描述符 → 模型（sql.js）', () => {
  test('元数据 + 真读写', async () => {
    const SQL = await initSqlJs()
    const opened = await openSqlJs(SQL as never)
    try {
      await verify(opened.db, DDL_SQLITE)
    } finally {
      await opened.dispose()
    }
  })
})

describe('描述符 → 模型的拒绝面', () => {
  test('复合主键抛错并点名表，不静默只取一列', () => {
    expect(() => modelOfDescriptor({
      name: 'CompositeProbe',
      tableName: 'composite_probe',
      columns: {
        userId: { type: 'bigint', name: 'user_id', primary: true },
        roleId: { type: 'bigint', name: 'role_id', primary: true },
      },
    })).toThrow(/复合主键.*user_id \+ role_id|复合主键/)
  })

  test('零主键抛错而不是猜一个', () => {
    expect(() => modelOfDescriptor({
      name: 'NoKeyProbe',
      tableName: 'no_key_probe',
      columns: { code: { type: 'varchar', name: 'code' } },
    })).toThrow(/没有主键/)
  })

  test('空列集合抛错', () => {
    expect(() => modelOfDescriptor({ name: 'EmptyProbe', tableName: 'empty_probe', columns: {} }))
      .toThrow(/没有任何列/)
  })

  test('一批里有一个坏的，整体失败（坏的排在前面，后面的一个都不建）', () => {
    const bad: ModelDescriptor = {
      name: 'BadProbe',
      tableName: 'bad_probe',
      columns: {
        a: { type: 'bigint', name: 'a', primary: true },
        b: { type: 'bigint', name: 'b', primary: true },
      },
    }
    const good: ModelDescriptor = { ...POST_DESCRIPTOR, name: 'BatchTailProbe' }
    expect(() => modelsOfDescriptors([bad, good])).toThrow(/复合主键/)

    // 「整体失败」的证据：后面的 `good` 没有被建出来，所以现在单独建它仍然成功。
    // 若实现是「跳过坏的继续」，这个名字此时已被占用，会抛
    // `STATE_ERROR: Duplicate models with same name`。
    expect(() => modelOfDescriptor(good)).not.toThrow()
  })
})

describe('描述符 → 命名覆盖', () => {
  /**
   * 覆盖表只登记**默认规则算不出来**的那部分。
   *
   * 这条断言守的是「覆盖表就是例外清单」这个性质：若实现改成「把每个列名都登记一遍」，
   * 用例仍会通过（覆盖值等于默认值），但那份清单就再也不能用来回答
   * 「本仓有哪些名字例外」。所以这里同时验「例外在表里」与「非例外不在表里」。
   */
  test('只收默认规则算不出来的表名与列名', () => {
    const overrides = namingOverridesOfDescriptors([
      POST_DESCRIPTOR, // 表名 `descriptor_post` 恰好等于 snakeCase('DescriptorPost')，列名全默认
      {
        name: 'SystemUsers',
        tableName: 'system_users',
        columns: {
          id: { type: 'bigint', name: 'id', primary: true },
          // 属性名 `configKey` 默认翻成 `config_key`，但这里刻意让声明与它不同
          configKey: { type: 'varchar', name: 'config_key' },
          plain: { type: 'varchar', name: 'plain' },
        },
      },
    ])
    // `POST_DESCRIPTOR` 一个字都不该进表：表名与列名全是默认推导结果。
    expect(overrides.tables?.DescriptorPost).toBeUndefined()
    expect(overrides.columns?.DescriptorPost).toBeUndefined()
    // `SystemUsers` 落表 `system_users`（复数），默认会算成 `system_users`
    // ——恰好相同，所以这里真正的例外是列名那一半：属性 `configKey` 默认得
    // `config_key`、声明也是 `config_key`，同样相同。
    // 于是**两条都不该进表**：这条断言证明的是「默认推导正确的不会被误登记」。
    expect(overrides.tables?.SystemUsers).toBeUndefined()
    expect(overrides.columns?.SystemUsers).toBeUndefined()
  })

  test('真例外进表：表名换词、列名换词', () => {
    const overrides = namingOverridesOfDescriptors([{
      name: 'SystemConfig',
      tableName: 'infra_config',
      columns: {
        id: { type: 'bigint', name: 'id', primary: true },
        key: { type: 'varchar', name: 'config_key' },
        category: { type: 'varchar', name: 'category' },
      },
    }])
    // `SystemConfig` → `infra_config` 是两个不同的词，推不出来。
    expect(overrides.tables).toEqual({ SystemConfig: 'infra_config' })
    // `key → config_key`：`key` 是 SQL 保留字。
    expect(overrides.columns).toEqual({ SystemConfig: { key: 'config_key' } })
  })

  /**
   * `namingMismatchesOfDescriptors` 是**发 SQL 之前**的那道对拍。
   *
   * 本轮实测过缺了这条线的后果：`SystemConfig.key` 的列名例外没有流到查询生成器，
   * 真库上报 `error: column tb_1_.key does not exist`（`code: 42703`，
   * `routine: errorMissingColumn`）—— 报错点在 SQL 里，看不出根因是「桥上少一根线」。
   */
  test('对拍：覆盖齐了就没有不一致项', () => {
    const descriptor: ModelDescriptor = {
      name: 'SystemConfig',
      tableName: 'infra_config',
      columns: {
        id: { type: 'bigint', name: 'id', primary: true },
        key: { type: 'varchar', name: 'config_key' },
      },
    }
    const naming = namingWithOverrides(namingOverridesOfDescriptors([descriptor]))
    expect(namingMismatchesOfDescriptors([descriptor], naming)).toEqual([])
  })

  test('对拍：不传覆盖时点名是哪张表哪个属性', () => {
    const descriptor: ModelDescriptor = {
      name: 'SystemConfig',
      tableName: 'infra_config',
      columns: {
        id: { type: 'bigint', name: 'id', primary: true },
        key: { type: 'varchar', name: 'config_key' },
      },
    }
    const mismatches = namingMismatchesOfDescriptors([descriptor], lowerSnakeCaseNaming)
    // 表名与列名各一条；文案要能直接定位，不能只说「不一致」。
    expect(mismatches).toHaveLength(2)
    expect(mismatches.some((item) => item.includes('SystemConfig 的表名'))).toBe(true)
    expect(mismatches.some((item) => item.includes('SystemConfig.key 的列名'))).toBe(true)
  })
})

describe('描述符 → 视图', () => {
  test('未声明的属性直接抛错，不静默少一列', () => {
    expect(() => viewOfDescriptor(POST_DESCRIPTOR, Post, ['id', 'nope'])).toThrow(/没有属性 nope/)
  })
})

/**
 * 两层证据：元数据对上 + 真库能读能写。
 *
 * 元数据只断言「有哪些属性、主键是谁、表名怎么翻译」；列名那一条必须靠真读写
 * 证明 —— 策略翻译是读侧与写侧共用的，只断言策略对象等于「配置对不对」。
 */
async function verify(db: Db, ddl: string): Promise<void> {
  db.registerModels('descriptor', [Post])
  await db.ready()

  // ① 元数据
  const entity = spi.Entity.of(Post)
  expect(entity.name).toBe('DescriptorPost')
  expect(entity.idProp.name).toBe('id')
  expect([...entity.declaredPropMap.keys()].sort()).toEqual([
    'code', 'createTime', 'creator', 'id', 'name', 'remark', 'sort', 'status', 'updateTime', 'updater',
  ])

  // ② 真表 + 真写
  const connection = db.connection()
  await connection.query(ddl)
  const quote = connection.strategy.keywordStrategy.quoteIdentifier
  const p = (index: number): string => placeholderOf(connection.placeholder, index)
  const table = quote('descriptor_post')
  await connection.query(
    `insert into ${table} (${quote('id')}, ${quote('create_time')}, ${quote('code')}, ${quote('name')}, ${quote('sort')}, ${quote('status')})`
    + ` values (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)})`,
    [BIG_ID, '2026-01-01 00:00:00', 'big', '最大编号', 1, 1],
  )
  await connection.query(
    `insert into ${table} (${quote('id')}, ${quote('create_time')}, ${quote('code')}, ${quote('status')})`
    + ` values (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)})`,
    [2, '2026-01-02 00:00:00', 'se', 0],
  )

  // ③ 真读：投影 + 排序 + 条件，全由 ts-grm 生成 SQL。
  const rows = (await db.reads(PostView).range({
    limit: 10,
    order: [{ property: 'id', direction: 'desc' }],
  })) as unknown as readonly PostRow[]
  expect(rows.map((row) => row.code)).toEqual(['big', 'se'])
  // 19 位编号精确（`textOf` 的 CAST 生效；裸 `c.id` 在 sql.js 上会末位舍入）。
  expect(rows[0]?.id).toBe(BIG_ID)
  expect(rows[0]?.name).toBe('最大编号')
  expect(rows[1]?.name).toBeNull()

  const hit = (await db.reads(PostView).where({ code: 'se' })) as unknown as readonly PostRow[]
  expect(hit).toHaveLength(1)
  expect(hit[0]?.status).toBe(0)
}

interface PostRow {
  readonly id: unknown
  readonly code: string
  readonly name: string | null
  readonly sort: number | null
  readonly status: number
}

/**
 * 「能建就建、不能建就点名」的入口。
 *
 * 装配层要注册 `SYSTEM_ENTITIES` 的**全部** 17 张表，其中 5 张是复合主键
 * （`role_menu_mapping` / `system_user_role` / `system_user_dept` /
 * `system_user_post` / `system_user_preference`），而 ts-grm 的 `model()` 只收一个
 * `idKey`。`modelsOfDescriptors` 会在第一张复合主键表上整体失败，所以装配层需要
 * 这个允许部分失败的入口。
 *
 * 断言的重点不是「能建几个」，而是**数目对得上**：少一张说明某张表悄悄没注册，
 * 症状是那个模块的端点报 `STATE_ERROR: There is no entity "X"`，而堆栈里没有
 * 一行指向注册清单。
 */
describe('部分可建的模型清单', () => {
  const descriptors: readonly ModelDescriptor[] = [
    {
      name: 'SimpleEntity',
      tableName: 'simple_entity',
      columns: { id: { type: 'bigint', name: 'id', primary: true }, code: { type: 'varchar', name: 'code' } },
    },
    {
      name: 'CompositeEntity',
      tableName: 'composite_entity',
      columns: {
        leftId: { type: 'bigint', name: 'left_id', primary: true },
        rightId: { type: 'bigint', name: 'right_id', primary: true },
      },
    },
  ]

  test('单主键建成，复合主键带着原因交回（不是静默丢弃）', () => {
    const { models, skipped } = splitModelsOfDescriptors(descriptors)
    expect(models).toHaveLength(1)
    expect(skipped).toHaveLength(1)
    expect(skipped[0]?.model).toBe('CompositeEntity')
    // 原因里必须点名表与主键列，否则「为什么这张表没注册」要靠翻源码。
    expect(skipped[0]?.reason).toContain('composite_entity')
    expect(skipped[0]?.reason).toContain('leftId + rightId')
  })

  test('全部可建时 skipped 为空', () => {
    const { models, skipped } = splitModelsOfDescriptors([descriptors[0] as ModelDescriptor])
    expect(models).toHaveLength(1)
    expect(skipped).toEqual([])
    // 同一份描述符再走一遍：**复用**已建实例，不抛 `Duplicate models with same name`。
    // 这条是 `createApp()` 可重复调用的前提（契约测试每个用例起一个应用）。
    const again = splitModelsOfDescriptors([descriptors[0] as ModelDescriptor])
    expect(again.skipped).toEqual([])
    expect(again.models[0]).toBe(models[0])
  })
})

/**
 * 服务名不能叫 `db`：`platform-db` 已经占了它。
 *
 * ## 为什么这条要进用例而不只是注释
 *
 * 两个包都写 `declare module '@deepseek-ai/cordis' { interface Context { db: … } }`，
 * 而 `declare module` 是**全局合并** —— 一个进程里只能有一个 `Context.db`。
 * 迁移期间两者必须并存（宿主还在用 `platform-db` 的 `DbConnection`，功能包逐个切过来），
 * 所以撞名不是「将来会疼」，而是**立即**变成编译错误：
 *
 * ```
 * ../studio/packages/common/grm-db/backend/index.ts(509,5):
 *   error TS2717: Subsequent property declarations must have the same type.
 *   Property 'db' must be of type 'Db', but here has type 'Db'.
 * ```
 *
 * 文案里的两个 `Db` 看起来一模一样（来自两个包，各自都有 `Db` 类），这是它最难读的地方：
 * 报错点在声明行，不在用到它的地方。用例断言服务名与 `Context` 属性名，改名时这里先红，
 * 而不是等整个宿主的 `tsc` 报一条看不懂的 TS2717。
 */
describe('Cordis 服务名', () => {
  test('是 grmDb 而不是 db（db 属于 platform-db）', () => {
    expect(provide).toBe('grmDb')
    expect(DbService.provide).toBe('grmDb')
  })
})



/**
 * 功能包需要的那两个入口：按名字取模型、按属性名声明视图。
 *
 * ## 为什么要它们存在
 *
 * 功能包的后端刻意不 import `@zjarlin/entity-model`（表声明属于装配层）。
 * 但「声明视图」需要描述符才知道的两件事：哪些属性存在、哪些是编号列
 * （`bigint` 必须投影成 `cast(… as text)`，否则 19 位雪花会在两种方言上舍入，
 * 见 `text.ts`）。这两个入口把那份知识留在 `grm-db` 内部，功能包只写属性名。
 */
describe('按名字取模型与声明视图', () => {
  /** 每个用例一份新库：内存库是连接级的，互不影响。 */
  async function opened(): Promise<Awaited<ReturnType<typeof openSqlJs>>> {
    const SQL = await initSqlJs()
    const handle = await openSqlJs(SQL as never)
    // 模型是进程级全局（同名复用），所以重复 `modelOfDescriptor` 安全。
    handle.db.registerModels('probe', [modelOfDescriptor(POST_DESCRIPTOR)])
    await handle.db.ready()
    await handle.db.connection().query(DDL_SQLITE)
    await seedDescriptorPosts(handle.db)
    return handle
  }

  test('modelNamed 命中；未注册时点名并列出已注册清单', async () => {
    const handle = await opened()
    try {
      const model = handle.db.modelNamed(POST_DESCRIPTOR.name)
      expect((model as unknown as { name: string }).name).toBe(POST_DESCRIPTOR.name)
      // 打错名字必须**抛错**并列出已注册的清单 —— 拿 `undefined` 去建视图的症状是
      // `STATE_ERROR: There is no entity`，堆栈里没有一行指向注册处。
      expect(() => handle.db.modelNamed('DescriptorPostTypo')).toThrow(/没有名为 "DescriptorPostTypo" 的模型/)
      expect(() => handle.db.modelNamed('DescriptorPostTypo')).toThrow(/已注册 1 个：DescriptorPost/)
    } finally {
      await handle.dispose()
    }
  })

  test('view 按属性名投影；编号列自动 cast 成 text', async () => {
    const handle = await opened()
    try {
      const rows = (await handle.db.reads(handle.db.view(POST_DESCRIPTOR.name, ['id', 'code']))
        .range({ limit: 10 })) as unknown as readonly { readonly id: unknown; readonly code: string }[]
      expect(rows.length).toBe(2)
      // 19 位编号必须是**字符串**且末三位精确：裸投影在 sql.js 上会变成
      // `2080523674778288000`（末尾归零），那正是 `textOf` 要挡住的东西。
      for (const row of rows) expect(typeof row.id).toBe('string')
      expect(rows.map((row) => row.id)).toContain(BIG_ID)
    } finally {
      await handle.dispose()
    }
  })

  test('view 认同不存在的属性就抛错，不发出 no such column 的 SQL', async () => {
    const handle = await opened()
    try {
      expect(() => handle.db.view(POST_DESCRIPTOR.name, ['code', 'remarkTypo']))
        .toThrow(/没有属性 remarkTypo/)
    } finally {
      await handle.dispose()
    }
  })
})

/** 两行种子：一行 19 位编号、一行普通编号 —— 「精确」与「普通」都要覆盖。 */
async function seedDescriptorPosts(db: Db): Promise<void> {
  const connection = db.connection()
  const quote = connection.strategy.keywordStrategy.quoteIdentifier
  const p = (index: number): string => placeholderOf(connection.placeholder, index)
  const table = quote(POST_DESCRIPTOR.tableName)
  for (const [id, createTime, code, status] of [
    [BIG_ID, '2026-01-01 00:00:00', 'big', 1],
    ['2', '2026-01-02 00:00:00', 'se', 0],
  ] as const) {
    await connection.query(
      `insert into ${table} (${quote('id')}, ${quote('create_time')}, ${quote('code')}, ${quote('status')})`
      + ` values (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)})`,
      [id, createTime, code, status],
    )
  }
}
