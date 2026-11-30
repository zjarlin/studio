// 判据是「东八区偏 8 小时」，本机/CI 若在 UTC 上跑，UTC getter 与本地 getter 同值，
// 缺陷会**空转**（旧实现也能全绿）。必须先钉住时区再做断言。
process.env.TZ = 'Asia/Shanghai'

const { describe, expect, test } = await import('bun:test')
const { MenuReadService } = await import('../backend/index.ts')
type MenuReadDbConnection = import('../backend/menu-read.ts').MenuReadDbConnection
type QueryPort<T> = import('@zjarlin/grm-db/backend').QueryPort<T>

/**
 * `PostgreSQL` 侧的时间列：`pg` 把 `timestamp without time zone` 解析成 `Date`
 * （**按本地时区**解释字面量）。菜单读侧必须用本地 getter 取回墙钟时间。
 *
 * 为什么不能只靠 `menu-read.test.ts`：那份跑在**真 sql.js** 上，`TIMESTAMP` 是 TEXT，
 * 于是「`Date` 分支」一次都没执行过 —— 而线上 PostgreSQL 走的正是那个分支。
 *
 * 这里用一个只实现 `queries()` 的假连接（`MenuReadDbConnection` 就是
 * `Pick<Db, 'queries'>`），把 `createTime` / `updateTime` 造成 `Date` 直接喂进去。
 * 断言的是**墙钟**，不是「有值」—— 缺陷正是「有值但偏了 8 小时」，只断言有值会全绿。
 */
function dbOf(row: Record<string, unknown>): MenuReadDbConnection {
  const port: QueryPort<Record<string, unknown>> = {
    list: async () => [row],
    count: async () => 1,
    range: async () => [row],
    page: async () => ({ rows: [row], totalRowCount: 1 }),
  }
  return { queries: () => port } as unknown as MenuReadDbConnection
}

const ROW = {
  id: '1',
  name: '系统管理',
  permission: null,
  type: '1',
  sort: '1',
  parentId: null,
  path: '/system',
  icon: null,
  component: null,
  componentName: null,
  visible: true,
  keepAlive: true,
  alwaysShow: true,
}

describe('菜单读侧的时间列：PostgreSQL 的 Date 走本地墙钟', () => {
  test('本地 10:00 的 Date 必须读成 10:00，不是 02:00', async () => {
    // `new Date(y, m-1, d, h, …)` 是**本地**时间，与 `pg` 解释 `timestamp` 的方式一致。
    const local = new Date(2026, 10, 24, 10, 0, 0)
    const read = new MenuReadService(dbOf({ ...ROW, createTime: local, updateTime: local }))

    const [view] = await read.findList({ name: null })
    expect(view?.createTime).toBe('2026-11-24 10:00:00')
    expect(view?.updateTime).toBe('2026-11-24 10:00:00')
  })

  test('东八区凌晨也一样：本地 01:30 不能退到前一天', async () => {
    const local = new Date(2026, 10, 24, 1, 30, 0)
    const read = new MenuReadService(dbOf({ ...ROW, createTime: local, updateTime: local }))

    const [view] = await read.findList({ name: null })
    expect(view?.createTime).toBe('2026-11-24 01:30:00')
  })

  test('毫秒被截掉；tree 与 breadcrumb 用的是同一份判据', async () => {
    const local = new Date(2026, 10, 24, 10, 0, 0, 619)
    const read = new MenuReadService(dbOf({ ...ROW, createTime: local, updateTime: local }))

    const tree = await read.findTree(null)
    expect(tree[0]?.createTime).toBe('2026-11-24 10:00:00')

    const breadcrumb = await read.findBreadcrumb('1')
    expect(breadcrumb.nodes[0]?.createTime).toBe('2026-11-24 10:00:00')
  })

  test('sql.js 的 TEXT 路径不受影响（截到秒，认 T 分隔符）', async () => {
    const read = new MenuReadService(dbOf({
      ...ROW,
      createTime: '2026-11-24T10:00:00.123456',
      updateTime: '2026-11-24 10:00:00',
    }))

    const [view] = await read.findList({ name: null })
    expect(view?.createTime).toBe('2026-11-24 10:00:00')
    expect(view?.updateTime).toBe('2026-11-24 10:00:00')
  })
})
