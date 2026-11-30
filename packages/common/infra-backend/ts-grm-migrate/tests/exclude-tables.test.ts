import { describe, expect, test } from 'bun:test'
import { compare, plan, DestructivePlanError } from '../backend/planner.ts'
import { PostgresDdlGenerator } from '../backend/ddl/postgres.ts'
import type { IntrospectionOptions, Introspector } from '../backend/introspector.ts'
import type { Schema, Table } from '../backend/schema/model.ts'
import { emptySchema } from '../backend/schema/model.ts'
import type { Diff } from '../backend/diff/types.ts'
import { createTableMatcher } from '../backend/table-filter.ts'

/**
 * `excludeTables`（上游 `alpha.8` 的物理表排除）**跨 planner 与 introspector** 的验收。
 *
 * ## 为什么不能只测匹配器
 *
 * `table-filter.test.ts` 只证明「这个 glob 匹配这个表名」。但这条能力真正会出错的地方
 * 在别处，且每一处都能单独把功能弄坏而匹配器全绿：
 *
 * | 出错点 | 症状 |
 * | --- | --- |
 * | 没把排除项传给 `introspect()` | 被排除的表**连列都被读了**，`onExcludedReference` 也就不会触发 |
 * | 只在现状侧筛、没在目标侧筛 | 模型声明了被排除的表 → differ 认为「要建它」，产出 `create table` |
 * | 只筛 diff 没筛 `ignored` | CLI 打出「范围外」清单少了被排除的那些，人以为它们被管着 |
 * | 越界检查用了「全部变更」而不是「真产生的变更」 | `create table` 也会被当成越界，首次接管必然抛错 |
 *
 * 所以本文件用**假 introspector**（能记录收到了什么参数）跑真 `compare()` / `plan()`。
 * 真库那条路由 `exclude-tables.pg.test.ts` 走（要 `TS_PG_URL`）。
 */

function column(name: string, type = 'text'): Table['columns'][number] {
  return {
    name,
    type,
    nullable: true,
    length: undefined,
    default: undefined,
    autoIncrement: false,
    ordinal: 1,
    comment: undefined,
  }
}

function table(name: string, columns: ReadonlyArray<string>, extra: Partial<Table> = {}): Table {
  return {
    name,
    columns: columns.map((column, index) => ({ ...column_(column), ordinal: index + 1 })),
    constraints: [],
    indexes: [],
    indexesManaged: false,
    ...extra,
  }
}

function column_(name: string): Table['columns'][number] {
  return {
    name,
    type: 'text',
    nullable: true,
    length: undefined,
    default: undefined,
    autoIncrement: false,
    ordinal: 1,
    comment: undefined,
  }
}

/**
 * 记录收到什么的假 introspector。
 *
 * 它**故意自己实现一遍 `excludeTables`**（而不是忽略），因为 `Introspector` 是开放接口 ——
 * planner 在两侧又筛了一次，就是为了防「某个实现不理会这个选项」。
 * 这里同时覆盖两条路：planner 传了参数（`seen`），planner 自己又筛了一道。
 */
function recording(schema: Schema): Introspector & { readonly seen: IntrospectionOptions[] } {
  const seen: IntrospectionOptions[] = []
  return {
    dialect: 'postgres',
    seen,
    async introspect(options?: IntrospectionOptions) {
      seen.push(options ?? {})
      const matcher = createTableMatcher(options?.excludeTables)
      // 被排除的表不读列 —— 这里用「整表不返回」表达，与真 introspector 的两阶段读取等价。
      return { tables: schema.tables.filter((candidate) => !matcher(candidate.name)) } as Schema
    },
  }
}

const ddl = new PostgresDdlGenerator()

/**
 * 把 `Change[]` 摊平成 `[kind, 表名]`。
 *
 * 存在的理由是一个**踩过的坑**：`CREATE_TABLE` 的 `table` 是整表对象，其余变更的
 * `table` 是字符串。直接写 `change.table === 'x'` 会把 CREATE_TABLE 全部漏掉，
 * 而漏掉的方向恰好是「断言 0 条 → 变绿」。
 */
function changesOf(diff: Diff): ReadonlyArray<readonly [string, string]> {
  return diff.changes.map((change) => [
    change.kind,
    typeof change.table === 'string' ? change.table : change.table.name,
  ] as const)
}

describe('excludeTables：参数确实下推到 introspector', () => {
  test('compare() 把 excludeTables 传给 introspect()', async () => {
    const introspector = recording(emptySchema())
    await compare({
      introspector,
      ddl,
      managed: { tables: ['system_users'] },
      excludeTables: ['platform_*'],
      targetSchema: async () => emptySchema(),
    })
    expect(introspector.seen).toHaveLength(1)
    expect(introspector.seen[0]?.excludeTables).toEqual(['platform_*'])
  })

  test('没配 excludeTables 时不传空数组（省略 = 「不减一层」）', async () => {
    const introspector = recording(emptySchema())
    await compare({
      introspector,
      ddl,
      managed: { tables: ['system_users'] },
      targetSchema: async () => emptySchema(),
    })
    // 传 `[]` 与不传在语义上相同，但在上游是两种形态；这里断言「不传」，
    // 免得将来某个实现在 `[]` 上走了不同分支而没人发现。
    expect(introspector.seen[0]?.excludeTables).toBeUndefined()
  })

  test('非法排除写法在**连库之前**就抛错', async () => {
    const introspector = recording(emptySchema())
    await expect(
      compare({
        introspector,
        ddl,
        managed: { tables: ['system_users'] },
        // 空串是「什么都不匹配」还是「匹配全部」？两种理解都能自圆其说 —— 所以拒绝。
        excludeTables: [''],
        targetSchema: async () => emptySchema(),
      }),
    ).rejects.toThrow()
    // 关键的一半：introspect() 一次都没被调到。否则症状是「连上了、读完了、才报配置错」。
    expect(introspector.seen).toHaveLength(0)
  })
})

describe('excludeTables：两侧都筛，且进 ignored', () => {
  test('模型声明了被排除的表 → 不产出 create table', async () => {
    const compared = await compare({
      introspector: recording(emptySchema()),
      ddl,
      // 白名单包含它（模型声明了），黑名单也包含它 —— 黑名单优先。
      managed: { tables: ['platform_agent', 'system_users'] },
      excludeTables: ['platform_agent'],
      targetSchema: async () => ({ tables: [table('platform_agent', ['id']), table('system_users', ['id'])] }),
    })
    // 目标侧被筛掉了，differ 看不到这张表 → 没有 CREATE_TABLE。
    //
    // 注意 `Change` 的两种 `table` 形状不同：`CREATE_TABLE` 带**整表对象**
    // （`{ kind: 'CREATE_TABLE', table: SchemaTable }`），其余带**表名字符串**。
    // 用 `change.table === '…'` 去筛 CREATE_TABLE 会恒为 false —— 那种写法会
    // 「因为筛不到所以断言 0 条通过」，正好掩盖掉「其实建了表」。
    expect(changesOf(compared.diff).map(([kind, table]) => `${kind}:${table}`)).toEqual([
      'CREATE_TABLE:system_users',
    ])
  })

  test('库里存在被排除的表 → **不读到它**，也就没有 drop table', async () => {
    // 合规的 introspector（`recording` 会自己执行 excludeTables）根本不会返回这张表。
    // 所以这里断言的是「一条 drop 都没有」，而不是「进了 ignored」——
    // 被排除的表应当在**读取阶段**就消失，连名字都不该回到规划器。
    const compared = await compare({
      introspector: recording({ tables: [table('platform_agent', ['id'])] }),
      ddl,
      managed: { tables: ['system_users'] },
      excludeTables: ['platform_agent'],
      targetSchema: async () => ({ tables: [table('system_users', ['id'])] }),
      destructive: 'allow',
    })
    expect(compared.diff.changes.filter((change) => change.kind === 'DROP_TABLE')).toHaveLength(0)
    // 而且它没进 ignored —— ignored 是「读到了但不管」，这张是「没读到」。
    expect(compared.ignored).not.toContain('platform_agent')
  })

  test('自定义 introspector 忽略 excludeTables 时，planner 自己兜住：不 drop、进 ignored', async () => {
    // 这是 `Introspector` 作为开放接口的真实风险：别人的实现完全可能不理会这个选项
    // （本仓的 `recording` 理会，所以上一条测不到这条路径）。planner 在两侧又筛了一次，
    // 就是为了这种实现 —— 不兜住的症状是「配了排除项，表还是进了 DROP」。
    const ignoring: Introspector = {
      dialect: 'postgres',
      async introspect() {
        // 故意原样返回，跳过 excludeTables。
        return { tables: [table('platform_agent', ['id'])] }
      },
    }
    const compared = await compare({
      introspector: ignoring,
      ddl,
      managed: { tables: ['system_users', 'platform_agent'] },
      excludeTables: ['platform_agent'],
      targetSchema: async () => ({ tables: [table('system_users', ['id'])] }),
      destructive: 'allow',
    })
    expect(compared.diff.changes.filter((change) => change.kind === 'DROP_TABLE')).toHaveLength(0)
    // 兜住之后仍然要在诊断里说清「这张表这次没被处理」，否则人会以为它归模型管。
    expect(compared.ignored).toContain('platform_agent')
  })

  test('被排除的表既不建也不删，且 plan() 不产出任何与它相关的语句', async () => {
    const result = await plan({
      introspector: recording({ tables: [table('platform_agent', ['id', 'legacy'])] }),
      ddl,
      managed: { tables: ['platform_agent'] },
      excludeTables: ['platform_agent'],
      targetSchema: async () => ({ tables: [table('platform_agent', ['id'])] }),
      destructive: 'allow',
    })
    expect(result.statements.join('\n')).not.toContain('platform_agent')
  })
})

describe('excludeTables：跨边界外键的越界闸（上游 exclude_reference）', () => {
  /**
   * 受管表被改，而它的外键指向一张被排除的表 —— 改这张受管表要动那条外键。
   * 这是**跨管理范围的破坏**，必须拦。
   */
  test('受管表有变更 + 外键指向被排除的表 → 抛 exclude_reference', async () => {
    // 现状：受管表 iot_device 的列类型是 text，模型要 integer → 产生 ALTER。
    const introspector: Introspector = {
      dialect: 'postgres',
      async introspect(options?: IntrospectionOptions) {
        options?.onExcludedReference?.('iot_device', 'platform_agent')
        return { tables: [table('iot_device', ['id', 'agent_id'])] }
      },
    }
    await expect(
      compare({
        introspector,
        ddl,
        managed: { tables: ['iot_device'] },
        excludeTables: ['platform_agent'],
        targetSchema: async () => ({
          tables: [table('iot_device', ['id', 'agent_id', 'extra_column'])],
        }),
      }),
    ).rejects.toThrow(/platform_agent/)
  })

  test('受管表没有任何变更 → 跨边界外键不该拦（否则首次接管必然抛错）', async () => {
    const introspector: Introspector = {
      dialect: 'postgres',
      async introspect(options?: IntrospectionOptions) {
        // 外键事实照报。
        options?.onExcludedReference?.('iot_device', 'platform_agent')
        return { tables: [table('iot_device', ['id'])] }
      },
    }
    const compared = await compare({
      introspector,
      ddl,
      managed: { tables: ['iot_device'] },
      excludeTables: ['platform_agent'],
      // 目标态与现状一致 → 零变更。
      targetSchema: async () => ({ tables: [table('iot_device', ['id'])] }),
    })
    expect(compared.diff.changes).toHaveLength(0)
  })

  test('反向边：被排除的表指着受管表，而受管表要改 → 同样抛（这条曾经漏掉）', async () => {
    // 本包第一版只报了「受管 → 排除」这一个方向。方向反了的后果不是崩溃，而是
    // **真正危险的那条边没人管**：`archive_2026`（被排除）指着 `orders`（受管），
    // 本次要给 `orders` 加列/改类型 —— 那条外键在同一个库上，会被连带重建/失效，
    // 而 `archive_2026` 明确说过「别管我」。
    const introspector: Introspector = {
      dialect: 'postgres',
      async introspect(options?: IntrospectionOptions) {
        // 事实：archive_2026 的外键指向 orders。
        options?.onExcludedReference?.('archive_2026', 'orders')
        return { tables: [table('orders', ['id'])] }
      },
    }
    await expect(
      compare({
        introspector,
        ddl,
        managed: { tables: ['orders'] },
        excludeTables: ['archive_*'],
        targetSchema: async () => ({ tables: [table('orders', ['id', 'note'])] }),
      }),
    ).rejects.toThrow(/archive_2026/)
  })

  test('反向边：受管表本次没有变更 → 不拦（否则「别人指着我」会让这张表永远动不了）', async () => {
    const introspector: Introspector = {
      dialect: 'postgres',
      async introspect(options?: IntrospectionOptions) {
        options?.onExcludedReference?.('archive_2026', 'orders')
        return { tables: [table('orders', ['id'])] }
      },
    }
    const compared = await compare({
      introspector,
      ddl,
      managed: { tables: ['orders'] },
      excludeTables: ['archive_*'],
      targetSchema: async () => ({ tables: [table('orders', ['id'])] }),
    })
    expect(compared.diff.changes).toHaveLength(0)
  })

  test('报错文案带的是 `(持有方, 被指向方)` 原序，两个方向都不会把参数写反', async () => {
    // 参数写反时错误信息会变成「orders -> archive_2026」，读者据此去找错的对象。
    // 上游 `diagnostic('exclude_reference', table.name, c.referencedTable)` 就是这个顺序。
    const introspector: Introspector = {
      dialect: 'postgres',
      async introspect(options?: IntrospectionOptions) {
        options?.onExcludedReference?.('archive_2026', 'orders')
        return { tables: [table('orders', ['id'])] }
      },
    }
    const error = await compare({
      introspector,
      ddl,
      managed: { tables: ['orders'] },
      excludeTables: ['archive_*'],
      targetSchema: async () => ({ tables: [table('orders', ['id', 'note'])] }),
    }).then(
      () => null,
      (reason: unknown) => reason as Error,
    )
    expect(error?.message).toContain('archive_2026 -> orders')
  })

  test('只建表（CREATE_TABLE）不算越界 —— 建一张新表不会动到别人的外键', async () => {
    const introspector: Introspector = {
      dialect: 'postgres',
      async introspect(options?: IntrospectionOptions) {
        // 这张新表建出来之后会指向 platform_agent，但本次只是 CREATE。
        options?.onExcludedReference?.('iot_device_backup', 'platform_agent')
        return emptySchema()
      },
    }
    const compared = await compare({
      introspector,
      ddl,
      managed: { tables: ['iot_device_backup'] },
      excludeTables: ['platform_agent'],
      targetSchema: async () => ({ tables: [table('iot_device_backup', ['id'])] }),
    })
    // 不抛错，且那条 CREATE 还在。
    expect(compared.diff.changes.some((change) => change.kind === 'CREATE_TABLE')).toBe(true)
  })
})

describe('excludeTables：与其它开关的边界', () => {
  test('被排除的表不能同时被 --prune 点名（自相矛盾）', async () => {
    // 「排除」= 迁移不管它；「prune」= 这次就要删它。两者同时出现是配置错误，
    // 静默取其中一个都会让人以为自己的意图生效了。
    await expect(
      plan({
        introspector: recording({ tables: [table('platform_agent', ['id'])] }),
        ddl,
        managed: { tables: ['system_users'] },
        excludeTables: ['platform_agent'],
        pruneTables: ['platform_agent'],
        targetSchema: async () => ({ tables: [table('system_users', ['id'])] }),
      }),
    ).rejects.toThrow()
  })

  test('破坏性变更被拦时仍是 DestructivePlanError，与排除项无关', async () => {
    // 排除项不该改变 `destructive: 'reject'` 的语义：剩下那些真破坏性变更照样拦。
    await expect(
      plan({
        introspector: recording({ tables: [table('system_users', ['id', 'to_be_dropped'])] }),
        ddl,
        managed: { tables: ['system_users'] },
        excludeTables: ['platform_agent'],
        targetSchema: async () => ({ tables: [table('system_users', ['id'])] }),
      }),
    ).rejects.toBeInstanceOf(DestructivePlanError)
  })
})
