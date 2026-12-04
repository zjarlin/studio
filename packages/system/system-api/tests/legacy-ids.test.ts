import { describe, expect, test } from 'bun:test'
import {
  LegacyIdGenerator,
  SLOT_COUNT,
  SLOT_LOCK_KEY_PREFIX,
  UNASSIGNED_SLOT,
  claimInstanceSlot,
  legacyBodyId,
  type SlotLockPort,
} from '../backend/legacy-ids.ts'

describe('LegacyIdGenerator', () => {
  test('生成的 id 落在 Number.MAX_SAFE_INTEGER 以内，且是十进制字符串', () => {
    // 这条不是「防御性断言」：Kotlin 的 41 位毫秒布局必然超过 2^53
    // （实测 JVM 产出 2123782952679591936），而 sql.js 绑定超安全整数的 number
    // 会静默丢精度，症状是「插入成功、按 id 查不到」。所以位布局必须换掉。
    const generator = new LegacyIdGenerator()
    const ids = Array.from({ length: 200 }, () => generator.next())
    for (const id of ids) {
      expect(typeof id).toBe('string')
      expect(/^\d+$/.test(id)).toBe(true)
      const asNumber = Number(id)
      expect(Number.isSafeInteger(asNumber)).toBe(true)
      // 精确往返：字符串 → number → 字符串必须还原，任何丢精度都会在这里现形。
      expect(String(asNumber)).toBe(id)
    }
  })

  test('单调递增，且不重复', () => {
    // `page` 在 `sort` 相同时按 `id ASC` 排；新行 id 比旧行小会让翻页顺序跳。
    const generator = new LegacyIdGenerator()
    const ids = Array.from({ length: 5000 }, () => generator.next())
    const unique = new Set(ids)
    expect(unique.size).toBe(ids.length)
    for (let index = 1; index < ids.length; index += 1) {
      expect(BigInt(ids[index] as string) > BigInt(ids[index - 1] as string)).toBe(true)
    }
  })

  test('同一毫秒内的连续调用不撞号（序列号在同一秒内自增）', () => {
    // 200 次 `next()` 大多落在同一秒里；如果序列号没起作用，这里全是同一个值。
    const generator = new LegacyIdGenerator()
    const ids = new Set(Array.from({ length: 200 }, () => generator.next()))
    expect(ids.size).toBe(200)
  })

  test('时钟回拨时夹紧并继续发号，不回绕、不抛错', () => {
    // 回拨来自 NTP 校时与容器迁移。抛错会让一次校时变成一串 500；
    // 回绕会发出重复 id，那是主键冲突，比排序偏差糟得多。
    const generator = new LegacyIdGenerator()
    const before = generator.next()
    const realNow = Date.now
    try {
      // 把时钟拨回 1 小时。
      Date.now = () => realNow() - 3600_000
      const after = Array.from({ length: 10 }, () => generator.next())
      for (const id of after) {
        expect(BigInt(id) > BigInt(before)).toBe(true)
      }
      expect(new Set(after).size).toBe(after.length)
    } finally {
      Date.now = realNow
    }
  })
})

describe('实例槽位：两个进程的 id 不能撞（2026-12-04 实测缺陷）', () => {
  /**
   * 修前（30 位秒 + 22 位序列、纯进程内）两个实例共用同一份 PostgreSQL 时，
   * 各自从序列 0 起算，**同一秒内必然发出同一批 id**。实测 80 次 `role/create`
   * 成功 40 次，另外 40 次是 `duplicate key`。
   *
   * 这里用两个生成器模拟两个实例：抢到不同槽位之后，同一秒内发出的 id 必须不相交。
   */
  test('不同槽位、同一秒，两个生成器的 id 集合不相交', () => {
    const a = new LegacyIdGenerator(0)
    const b = new LegacyIdGenerator(1)
    const idsA = new Set(Array.from({ length: 500 }, () => a.next()))
    const idsB = new Set(Array.from({ length: 500 }, () => b.next()))
    expect(idsA.size).toBe(500)
    expect(idsB.size).toBe(500)
    // 这一条就是那个缺陷的反面：修前两个生成器产出的 500 个 id **完全相同**。
    const shared = [...idsA].filter((id) => idsB.has(id))
    expect(shared).toEqual([])
  })

  test('未分配槽位与 0 号槽位互不相同（「忘了申请」不能撞到真实例）', () => {
    const unassigned = new LegacyIdGenerator()
    const zero = new LegacyIdGenerator(0)
    expect(unassigned.instanceSlot).toBe(UNASSIGNED_SLOT)
    const a = new Set(Array.from({ length: 200 }, () => unassigned.next()))
    const b = new Set(Array.from({ length: 200 }, () => zero.next()))
    expect([...a].filter((id) => b.has(id))).toEqual([])
  })

  test('槽位越界 / 非整数一律拒（写错位宽会让 id 溢出安全整数）', () => {
    expect(() => new LegacyIdGenerator(-1)).toThrow('实例槽位必须是')
    expect(() => new LegacyIdGenerator(SLOT_COUNT)).toThrow('实例槽位必须是')
    expect(() => new LegacyIdGenerator(1.5)).toThrow('实例槽位必须是')
  })

  test('发过号之后不能再换槽位（换了会让已落库那批与新的区间重叠）', () => {
    const generator = new LegacyIdGenerator()
    generator.next()
    expect(() => generator.useInstanceSlot(3)).toThrow('发号器已经开始发号')
    // 一次都没发时换得了。
    const fresh = new LegacyIdGenerator()
    fresh.useInstanceSlot(3)
    expect(fresh.instanceSlot).toBe(3)
  })

  test('槽位 63 不能通过 useInstanceSlot 抢到（它留给「未分配」）', () => {
    expect(() => new LegacyIdGenerator().useInstanceSlot(UNASSIGNED_SLOT)).toThrow('实例槽位必须是')
  })

  test('id 仍然落在安全整数内（槽位与序列一起算进来之后）', () => {
    const generator = new LegacyIdGenerator(SLOT_COUNT - 2)
    for (let index = 0; index < 100; index += 1) {
      const id = generator.next()
      expect(Number.isSafeInteger(Number(id))).toBe(true)
      expect(String(Number(id))).toBe(id)
    }
  })
})

describe('claimInstanceSlot：按 0..62 顺序抢，全满返回 null', () => {
  /** 一份假端口：记住谁被占了，模拟 advisory lock 的「有人在用」。 */
  const portOf = (taken: Set<number>) => {
    const locked: string[] = []
    const port: SlotLockPort = {
      async holdLock(key) {
        locked.push(key)
        const slot = Number(key.slice(SLOT_LOCK_KEY_PREFIX.length))
        if (taken.has(slot)) return null
        taken.add(slot)
        return {
          alive: async () => true,
          release: async () => {
            taken.delete(slot)
          },
        }
      },
    }
    return { port, locked }
  }

  test('空表拿到 0 号，键的形状是固定前缀 + 槽位号', async () => {
    const taken = new Set<number>()
    const { port, locked } = portOf(taken)
    const lease = await claimInstanceSlot(port)
    expect(lease?.slot).toBe(0)
    expect(locked).toEqual([`${SLOT_LOCK_KEY_PREFIX}0`])
    await lease!.release()
  })

  test('0 与 1 被占 → 拿到 2；release 之后 0 号能再被抢到', async () => {
    const taken = new Set<number>([0, 1])
    const { port } = portOf(taken)
    const lease = await claimInstanceSlot(port)
    expect(lease?.slot).toBe(2)
    await lease!.release()
    const reuse = await claimInstanceSlot(portOf(new Set<number>()).port)
    expect(reuse?.slot).toBe(0)
  })

  test('62 个全占 → null（不退到未分配槽位，宿主据此拒绝启动）', async () => {
    const taken = new Set<number>(Array.from({ length: SLOT_COUNT - 1 }, (_, index) => index))
    const { port } = portOf(taken)
    expect(await claimInstanceSlot(port)).toBeNull()
  })
})

describe('legacyBodyId', () => {
  test('字符串与数字都规范成十进制字符串', () => {
    expect(legacyBodyId('2')).toBe('2')
    expect(legacyBodyId('+2')).toBe('2')
    expect(legacyBodyId('0002')).toBe('2')
    expect(legacyBodyId(2)).toBe('2')
    // bigint 量级的字符串原样保留，不经 Number。
    expect(legacyBodyId('2080523674778288146')).toBe('2080523674778288146')
  })

  test('null 与缺键是 null，不是 0', () => {
    expect(legacyBodyId(null)).toBeNull()
    expect(legacyBodyId(undefined)).toBeNull()
  })

  test('超出安全整数的数字是「格式错误」，不是静默查错行', () => {
    // `{"id": 2123782952679591936}` 经 JSON.parse 已是 2123782952679592000。
    // 静默接受会按一个不存在的 id 去查/改，用户看到「角色不存在」而数据其实在。
    expect(() => legacyBodyId(2123782952679591936)).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('abc')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('1.0')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId('9223372036854775808')).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId({})).toThrow('请求参数 id 格式错误')
    expect(() => legacyBodyId(true)).toThrow('请求参数 id 格式错误')
  })

  test('参数名进文案（delete-list 用 ids 之外的名字时要能区分）', () => {
    expect(() => legacyBodyId('abc', 'roleId')).toThrow('请求参数 roleId 格式错误')
  })
})
