import { describe, expect, test } from 'bun:test'
import { LeaderLoop, type LeaderDbPort } from '../runtime/leader.ts'

/**
 * 选主循环的用例：**不跑真库**。
 *
 * 这里要验证的不是「锁能不能互斥」（那是 `tgm-ext/tests/lock.test.ts` 的职责，
 * 两种方言各有一份），而是**锁外面的那层循环**：
 *
 * 1. 当选时先把 `setup` 的结果交出去，再进 `run`；
 * 2. 落选时 `first` 给 `null`，且**继续重试**（不是退出）—— 这条错了的表现是
 *    「主实例挂掉之后备实例永远不接班」，而单实例部署上完全看不出来；
 * 3. 关停能打断等待（不打断就要等满一个重试间隔才退），且**退位 ≠ 关停**；
 * 4. `setup` 抛错不会静默吞掉，也不会让循环把「首次结论」改成后续任期的结果。
 *
 * 用一个记账的假锁而不是真 `Db`：真锁只有「成功/失败」两种结果，而这里要
 * 编排「第一次拿不到、第二次拿到」这种时序。真锁的那半边由 `tgm-ext` 自己的
 * 用例覆盖，两边合起来才是完整证据。
 */

/** 记账的假锁：按脚本依次给出「拿不到 / 拿到」，并记录 `block` 是否被执行。 */
function scriptedDb(script: readonly boolean[]): {
  readonly db: LeaderDbPort
  readonly attempts: () => number
  readonly inside: () => number
} {
  let attempts = 0
  let inside = 0
  const db: LeaderDbPort = {
    async tryLock<T>(_key: string, block: () => Promise<T>): Promise<T | null> {
      const grant = script[Math.min(attempts, script.length - 1)]
      attempts += 1
      if (grant !== true) return null
      inside += 1
      try {
        return await block()
      } finally {
        inside -= 1
      }
    },
  }
  return { db, attempts: () => attempts, inside: () => inside }
}

const FAST = { retryIntervalMillis: 5 }

describe('LeaderLoop 的任期语义', () => {
  test('当选：先跑 setup，再把结果交给 first，然后进 run', async () => {
    const events: string[] = []
    const { db, inside } = scriptedDb([true])
    const loop = new LeaderLoop<number>(db, 'k', {
      setup: async () => {
        events.push('setup')
        return 3
      },
      run: async (state, tenure) => {
        events.push(`run:${state}:${inside()}`)
        tenure.sleep(1)
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
      },
      ...FAST,
    })
    loop.start()
    expect(await loop.first).toBe(3)
    await loop.stop()
    // setup 必须在 run 之前；run 里能看到「锁确实被握着」（假锁的 inside 计数）。
    expect(events[0]).toBe('setup')
    expect(events[1]).toBe('run:3:1')
  })

  test('落选：first 给 null，且**继续重试**，第二次拿到就当选', async () => {
    const { db, attempts } = scriptedDb([false, true])
    const loop = new LeaderLoop<number>(db, 'k', {
      setup: async () => 1,
      run: async (_state, tenure) => {
        // 当选后立刻退位（返回），循环会再等一个间隔重试。
        await tenure.sleep(1)
      },
      ...FAST,
    })
    loop.start()
    expect(await loop.first).toBeNull()
    // 落选之后必须真的再试：拿到 attempts >= 2 说明没有「拿不到就永久退出」。
    await new Promise<void>((resolve) => setTimeout(resolve, 40))
    expect(attempts()).toBeGreaterThanOrEqual(2)
    await loop.stop()
  })

  test('退位 ≠ 关停：run 返回之后循环继续，stop 才真的停', async () => {
    let tenures = 0
    const { db, attempts } = scriptedDb([true])
    const loop = new LeaderLoop<number>(db, 'k', {
      setup: async () => 0,
      run: async () => {
        tenures += 1
        // 立即退位：模拟「run 因为某种原因返回」。
      },
      ...FAST,
    })
    loop.start()
    await loop.first
    await new Promise<void>((resolve) => setTimeout(resolve, 30))
    expect(tenures).toBeGreaterThanOrEqual(2)
    const before = attempts()
    await loop.stop()
    // 关停之后不再有新任期。
    await new Promise<void>((resolve) => setTimeout(resolve, 30))
    expect(attempts()).toBe(before)
  })

  test('stop 打断重试等待：不必等满一个间隔', async () => {
    const { db } = scriptedDb([false])
    const loop = new LeaderLoop<number>(db, 'k', {
      setup: async () => 0,
      run: async () => {},
      // 一秒的重试间隔，但关停应当立刻返回。
      retryIntervalMillis: 1_000,
    })
    loop.start()
    expect(await loop.first).toBeNull()
    const started = Date.now()
    await loop.stop()
    expect(Date.now() - started).toBeLessThan(500)
  })

  test('run 抛错：记进 onError 并重试，不会把首次结论改掉', async () => {
    const errors: unknown[] = []
    let fail = true
    const { db, attempts } = scriptedDb([true])
    const loop = new LeaderLoop<number>(db, 'k', {
      setup: async () => 7,
      run: async () => {
        if (fail) {
          fail = false
          throw new Error('现场连接断开')
        }
      },
      ...FAST,
      onError: (error) => errors.push(error),
    })
    loop.start()
    expect(await loop.first).toBe(7)
    await new Promise<void>((resolve) => setTimeout(resolve, 30))
    await loop.stop()
    // 首次结论保持 7（后续任期不改它）。
    expect(await loop.first).toBe(7)
    expect(errors.length).toBe(1)
    expect((errors[0] as Error).message).toBe('现场连接断开')
    expect(attempts()).toBeGreaterThanOrEqual(2)
  })

  test('首次结论前的错误：first reject，且循环不再重试', async () => {
    const { db, attempts } = scriptedDb([true])
    const loop = new LeaderLoop<number>(db, 'k', {
      setup: async () => {
        throw new Error('驱动没有实现 tryLock')
      },
      run: async () => {},
      ...FAST,
    })
    loop.start()
    let caught: unknown
    try {
      await loop.first
    } catch (error) {
      caught = error
    }
    expect((caught as Error | undefined)?.message).toBe('驱动没有实现 tryLock')
    const before = attempts()
    await new Promise<void>((resolve) => setTimeout(resolve, 30))
    // 配置问题重试一万次也不会变好，所以循环自己停下了。
    expect(attempts()).toBe(before)
    await loop.stop()
  })
})
