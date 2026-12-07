import { describe, expect, test } from 'bun:test'
import { principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'

import { RuntimeCrud } from '../backend/index.ts'

/**
 * **别处改了登记表，本进程什么时候看得见**（多实例共用同一 PostgreSQL）。
 *
 * ## 这一组要证伪的形状（实测，2026-12-04 双实例）
 *
 * 三份缓存（`resourceCache` / `resourceListCache` / `descriptors`）都是进程内的，只会被
 * 本进程的写路径刷新。于是实例 A 改一条登记，实例 B **永远**看不到 —— 直到 B 重启：
 *
 * ```
 * A: PUT /runtime-crud/runtime_resource/update {code: rt_cache_probe, definition: …加一列 flag}
 * B: GET /runtime-crud/rt_cache_probe/metadata   → 仍是旧的 [id, note]
 * B: GET /runtime-crud/resources                 → 没有 A 刚登记的编码
 * B: GET /runtime-crud/tables                    → 那张表仍标 registered: false
 * ```
 *
 * ## 为什么用假连接而不是真 PostgreSQL
 *
 * 这条判据的**全部**输入是「`db.queries()` 回了什么」与「`Date.now()` 到了哪一刻」，
 * 与 SQL 方言、真实事务都没有关系。真库会把用例变成 `TS_PG_URL` 门控的（本机与 CI
 * 都可能没起），于是这条判据在大多数时候是**静默跳过**的 —— 上一批「多实例」证据
 * 之所以缺了半年，正因为它只能靠真库验。
 *
 * 假连接只实现被测路径真正用到的两格：`dialect()` 与 `queries().list()`。其余成员
 * 一律不给：真用到了会立刻抛 `not a function`，不会静静走一条没被审过的分支。
 *
 * 时间用 `setSystemTime` 推：`REGISTRY_STAMP_TTL_MS` 是 1 秒，真等会让这组用例
 * 变成 5+ 秒，而它验的是「过期之后会不会去看一眼」，与真实时长无关。
 */

/** 登记表里的一行。 */
interface Row {
  readonly code: string
  readonly definition: string
}

/** `db.queries().list()` 收到的查询形状（只列出被测代码真正用的两格）。 */
interface FakeListQuery {
  readonly filters?: readonly { readonly property: string; readonly value: unknown }[]
  readonly orders?: readonly { readonly property: string; readonly direction: 'asc' | 'desc' }[]
}

/**
 * 一条「会记下快照读了几次」的假连接。
 *
 * ## 为什么要区分「快照读」与「资源读」
 *
 * 被测代码用**同一个** `db.queries()` 端口读两样东西：整张登记表（`resourceDefinitions`
 * 与新的快照探测）与一个编码（`findResource`）。两者都投影 `['code','definition']`，
 * 唯一的差别是**有没有 `code` 过滤**。所以这里按 filters 区分并分别计数：
 *
 * - `snapshotReads`：无过滤的整表读 —— 新探测每轮只该多一次；
 * - `resourceReads`：带 `code` 过滤的单条读 —— 缓存命中时应当为 0。
 *
 * 混在一起数会让「探测频率」这条判据失去意义（一个请求本来就会读一条资源）。
 *
 * ## 必须照 `filters` / `orders` 做
 *
 * 不筛的话 `findResource('ProbeRecord')` 会拿到第一行 `runtime_resource`，症状是
 * 403「没有该操作权限」—— 一个与被测改动毫无关系的红。不排序的话「按 code 有序」
 * 这条协议在假连接里被静默破坏，`/resources` 的顺序断言会变成断言夹具的书写顺序。
 */
function fakeDb(input: {
  readonly dialect?: 'postgres' | 'sqlite'
  readonly rows: () => readonly Row[]
  /** 让某一次快照读挂住（验并发去重时用）。 */
  readonly gate?: Promise<void>
}) {
  const snapshotReads: number[] = []
  const resourceReads: number[] = []
  const list = async (query?: FakeListQuery) => {
    const wanted = query?.filters?.find((filter) => filter.property === 'code')?.value
    if (wanted === undefined) {
      snapshotReads.push(Date.now())
      await input.gate
    } else {
      resourceReads.push(Date.now())
    }
    let rows = input.rows().filter((row) => wanted === undefined || row.code === wanted)
    for (const order of [...(query?.orders ?? [])].reverse()) {
      const direction = order.direction === 'desc' ? -1 : 1
      rows = [...rows].sort((left, right) => {
        const a = String((left as unknown as Record<string, unknown>)[order.property] ?? '')
        const b = String((right as unknown as Record<string, unknown>)[order.property] ?? '')
        return a.localeCompare(b) * direction
      })
    }
    return rows.map((row) => ({ code: row.code, definition: row.definition }))
  }
  const db = {
    dialect: () => input.dialect ?? 'postgres',
    queries: () => ({ list }),
    // 这些端口在「读一条登记」的路上不该被碰到。故意写成抛错而不是留空：
    // 一旦某个改动让读路径掉进写端口，用例会响亮失败，而不是安静地用了假数据。
    connection: () => {
      throw new Error('读登记不该直接拿 connection()')
    },
    useDescriptors: () => () => undefined,
  }
  return { db, snapshotReads, resourceReads }
}

function signedIn(permissions: readonly string[]): HttpContext {
  return {
    principal: principal({ userId: 1, userType: 1, tenantId: '7', permissions, roles: [] }),
    visitTenantId: '7',
  }
}

const REGISTRY_ROW: Row = {
  code: 'runtime_resource',
  definition: JSON.stringify({
    code: 'runtime_resource',
    table: 'runtime_resource',
    id: 'code',
    permissions: {
      read: 'runtime_resource:read',
      create: 'runtime_resource:create',
      update: 'runtime_resource:update',
      delete: 'runtime_resource:delete',
    },
    option: {
      title: '元数据管理',
      rowKey: 'code',
      column: [
        { prop: 'code', type: 'input', storage: { column: 'code', type: 'string', nullable: false, create: true, update: false } },
        { prop: 'definition', type: 'textarea', storage: { column: 'definition', type: 'string', nullable: false, create: true, update: true } },
      ],
    },
  }),
}

/** 一张业务登记；`note` 是唯一可写的业务列。 */
function probeRow(extraColumns: readonly Record<string, unknown>[] = []): Row {
  return {
    code: 'ProbeRecord',
    definition: JSON.stringify({
      code: 'ProbeRecord',
      table: 'probe_record',
      id: 'id',
      tenantColumn: undefined,
      permissions: { read: 'probe:read', create: 'probe:create', update: 'probe:update', delete: 'probe:delete' },
      option: {
        title: '探针',
        rowKey: 'id',
        column: [
          { prop: 'id', type: 'number', storage: { column: 'id', type: 'long', nullable: false, create: true, update: false } },
          { prop: 'note', type: 'input', storage: { column: 'note', type: 'string', nullable: true } },
          ...extraColumns,
        ],
      },
    }),
  }
}

const FLAG_COLUMN = {
  prop: 'flag',
  type: 'input',
  storage: { column: 'flag', type: 'string', nullable: true },
}

describe('登记表的外部变更', () => {
  test('另一个实例改了定义 ⇒ TTL 到期后本进程看到新列', async () => {
    const state: Row[] = [REGISTRY_ROW, probeRow()]
    const { db, snapshotReads, resourceReads } = fakeDb({ rows: () => state })
    const runtime = new RuntimeCrud(db as never)

    const first = await runtime.metadata('ProbeRecord', signedIn(['probe:read'])) as {
      readonly option: { readonly column: readonly { readonly prop: string }[] }
    }
    expect(first.option.column.map((column) => column.prop)).toEqual(['id', 'note'])
    expect(snapshotReads.length).toBe(1)
    // `metadata()` 要读**两条**资源：被问的那一条 + `runtime_resource` 自身
    // （它决定 `metadataEditable`）。数量写死是有意的：多读一条就是一次回归。
    expect(resourceReads.length).toBe(2)

    // 「另一个实例」写库：本进程完全不知道，缓存里还是旧定义。
    state[1] = probeRow([FLAG_COLUMN])
    const stale = await runtime.metadata('ProbeRecord', signedIn(['probe:read'])) as {
      readonly option: { readonly column: readonly { readonly prop: string }[] }
    }
    expect(stale.option.column.map((column) => column.prop)).toEqual(['id', 'note'])
    // TTL 内不再读第二次（这一格同时守着「别变成每请求一条全表读」）。
    expect(snapshotReads.length).toBe(1)
    // 资源也没有重读：缓存命中时不该再发单条查询。
    expect(resourceReads.length).toBe(2)

    // 推过 TTL：这一读必须发现变化，并丢掉缓存。
    const now = Date.now()
    const realNow = Date.now
    let offset = 0
    // 只推 `Date.now`，不动 `setTimeout` —— 用例里没有任何等待，改全局计时器没有意义。
    Date.now = () => realNow.call(Date) + offset
    try {
      offset = 2_000
      const fresh = await runtime.metadata('ProbeRecord', signedIn(['probe:read'])) as {
        readonly option: { readonly column: readonly { readonly prop: string }[] }
      }
      expect(fresh.option.column.map((column) => column.prop)).toEqual(['id', 'note', 'flag'])
      expect(snapshotReads.length).toBe(2)
    } finally {
      Date.now = realNow
      void now
    }
  })

  test('另一个实例新增一条登记 ⇒ TTL 到期后出现在 /resources', async () => {
    const state: Row[] = [REGISTRY_ROW]
    const { db } = fakeDb({ rows: () => state })
    const runtime = new RuntimeCrud(db as never)
    const before = await runtime.resources(signedIn(['*:*'])) as readonly { readonly code: string }[]
    expect(before.map((entry) => entry.code)).toEqual(['runtime_resource'])

    state.push(probeRow())
    const realNow = Date.now
    const now = realNow()
    Date.now = () => now + 2_000
    try {
      const after = await runtime.resources(signedIn(['*:*'])) as readonly { readonly code: string }[]
      expect(after.map((entry) => entry.code)).toEqual(['ProbeRecord', 'runtime_resource'])
    } finally {
      Date.now = realNow
    }
  })

  test('另一个实例删掉一条登记 ⇒ TTL 到期后 /resources 不再有它', async () => {
    const state: Row[] = [REGISTRY_ROW, probeRow()]
    const { db } = fakeDb({ rows: () => state })
    const runtime = new RuntimeCrud(db as never)
    expect((await runtime.resources(signedIn(['*:*'])) as readonly { readonly code: string }[]).length).toBe(2)

    state.pop()
    const realNow = Date.now
    const now = realNow()
    Date.now = () => now + 2_000
    try {
      const after = await runtime.resources(signedIn(['*:*'])) as readonly { readonly code: string }[]
      expect(after.map((entry) => entry.code)).toEqual(['runtime_resource'])
    } finally {
      Date.now = realNow
    }
  })

  test('登记表没变 ⇒ 过 TTL 后重读一次，但**不**清缓存', async () => {
    const state: Row[] = [REGISTRY_ROW, probeRow()]
    const { db, snapshotReads, resourceReads } = fakeDb({ rows: () => state })
    const runtime = new RuntimeCrud(db as never)
    await runtime.metadata('ProbeRecord', signedIn(['probe:read']))
    expect(snapshotReads.length).toBe(1)

    const realNow = Date.now
    const now = realNow()
    Date.now = () => now + 2_000
    try {
      // 重读一次（`snapshotReads` 变 2）……
      await runtime.metadata('ProbeRecord', signedIn(['probe:read']))
      expect(snapshotReads.length).toBe(2)
      // ……但内容相同，所以下一次请求不再读（TTL 被重新起算，不是「每请求一次」）。
      await runtime.metadata('ProbeRecord', signedIn(['probe:read']))
      expect(snapshotReads.length).toBe(2)
    } finally {
      Date.now = realNow
    }
  })

  test('TTL 到期时并发 N 个请求只读一次登记表（不制造尖峰）', async () => {
    const state: Row[] = [REGISTRY_ROW, probeRow()]
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { db, snapshotReads } = fakeDb({ rows: () => state, gate })
    const runtime = new RuntimeCrud(db as never)
    // 先让缓存热起来（这一读走正常路径，不受 gate 影响前先放行一次）。
    const warm = runtime.metadata('ProbeRecord', signedIn(['probe:read']))
    // 首个快照读也要放行，否则会一直挂着。
    await new Promise((resolve) => setTimeout(resolve, 30))
    release?.()
    await warm
    expect(snapshotReads.length).toBe(1)

    const realNow = Date.now
    const now = realNow()
    Date.now = () => now + 2_000
    try {
      // 20 个请求同时进（TTL 已过期）——它们必须共用同一次读取。
      const calls = Array.from({ length: 20 }, () => runtime.metadata('ProbeRecord', signedIn(['probe:read'])))
      // 让它们都走到 `await` 之后再放行，`??=` 的判据才有意义。
      await new Promise((resolve) => setTimeout(resolve, 60))
      release?.()
      await Promise.all(calls)
      expect(snapshotReads.length).toBe(2)
    } finally {
      Date.now = realNow
    }
  })

  test('sqlite 上不做外部变更探测（单机形态没有第二个写者）', async () => {
    const state: Row[] = [REGISTRY_ROW, probeRow()]
    const { db, snapshotReads, resourceReads } = fakeDb({ dialect: 'sqlite', rows: () => state })
    const runtime = new RuntimeCrud(db as never)
    const realNow = Date.now
    const now = realNow()
    Date.now = () => now + 60_000
    try {
      await runtime.metadata('ProbeRecord', signedIn(['probe:read']))
      await runtime.metadata('ProbeRecord', signedIn(['probe:read']))
      // 快照一次都不读：sqlite 上这条探测是纯开销。
      expect(snapshotReads.length).toBe(0)
      // 但资源本身仍按需读——第一次读两条（`ProbeRecord` + `runtime_resource`），
      // 之后命中缓存（这一格同时守着「关掉探测 ≠ 关掉缓存」）。
      expect(resourceReads.length).toBe(2)
    } finally {
      Date.now = realNow
    }
  })

  test('读快照失败不把业务请求变成 500（库抖动时跳过这一轮）', async () => {
    let fail = false
    const state: Row[] = [REGISTRY_ROW, probeRow()]
    const db = {
      dialect: () => 'postgres',
      queries: (_model: string, _props: readonly string[]) => ({
        list: async (query?: { readonly filters?: readonly { readonly property: string; readonly value: unknown }[] }) => {
          if (fail) throw new Error('connection terminated')
          const wanted = query?.filters?.find((filter) => filter.property === 'code')?.value
          return state
            .filter((row) => wanted === undefined || row.code === wanted)
            .map((row) => ({ code: row.code, definition: row.definition }))
        },
      }),
      connection: () => {
        throw new Error('读登记不该直接拿 connection()')
      },
      useDescriptors: () => () => undefined,
    }
    const runtime = new RuntimeCrud(db as never)
    await runtime.metadata('ProbeRecord', signedIn(['probe:read']))

    fail = true
    const realNow = Date.now
    const now = realNow()
    Date.now = () => now + 2_000
    try {
      // 快照读炸了，但缓存还在：这一请求必须正常回旧定义，而不是 500。
      const still = await runtime.metadata('ProbeRecord', signedIn(['probe:read'])) as {
        readonly option: { readonly column: readonly { readonly prop: string }[] }
      }
      expect(still.option.column.map((column) => column.prop)).toEqual(['id', 'note'])
    } finally {
      Date.now = realNow
    }
  })
})
