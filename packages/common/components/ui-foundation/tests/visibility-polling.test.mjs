import test from 'node:test'
import assert from 'node:assert/strict'
import { createVisibilityPolling } from '../frontend/vue/visibility-polling.mjs'

class FakeClock {
  hidden = false
  timers = new Map()
  listeners = new Set()
  sequence = 0
  nowMs = 0

  now() {
    return this.nowMs
  }

  setTimer(fn, ms) {
    const id = ++this.sequence
    this.timers.set(id, { fn, ms })
    return id
  }

  clearTimer(id) {
    this.timers.delete(id)
  }

  isHidden() {
    return this.hidden
  }

  onVisibilityChange(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setHidden(value) {
    this.hidden = value
    for (const listener of this.listeners) listener()
  }

  /** 触发当前所有到期定时器；回调里新排的下一轮不会在同一次 tick 执行。 */
  fireTimers() {
    const pending = [...this.timers.values()]
    this.timers.clear()
    for (const timer of pending) timer.fn()
  }
}

const deferred = () => {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** run() 是 async：callback 之后的 finally（排下一轮）落在微任务里，断言前先让它跑完。 */
const flush = () => Promise.resolve()

test('启动后按间隔排下一轮，停止后不再排', async () => {
  const clock = new FakeClock()
  let calls = 0
  const polling = createVisibilityPolling({
    callback: () => {
      calls += 1
    },
    intervalMs: 1000,
    clock
  })

  polling.start()
  assert.equal(calls, 1)
  await flush()
  assert.equal(clock.timers.size, 1)
  assert.equal([...clock.timers.values()][0].ms, 1000)

  clock.fireTimers()
  await flush()
  assert.equal(calls, 2)
  polling.stop()
  assert.equal(clock.timers.size, 0)
  clock.fireTimers()
  assert.equal(calls, 2)
  polling.dispose()
})

test('页面隐藏清定时器，恢复可见补一轮', async () => {
  const clock = new FakeClock()
  let calls = 0
  const polling = createVisibilityPolling({
    callback: () => {
      calls += 1
    },
    intervalMs: 1000,
    clock
  })

  polling.start()
  await flush()
  clock.setHidden(true)
  assert.equal(clock.timers.size, 0)
  clock.fireTimers()
  assert.equal(calls, 1)

  clock.setHidden(false)
  await flush()
  assert.equal(calls, 2)
  assert.equal(clock.timers.size, 1)
  polling.dispose()
})

test('上一轮未结束时不重叠，结束后只排一次', async () => {
  const clock = new FakeClock()
  const gate = deferred()
  let calls = 0
  const polling = createVisibilityPolling({
    callback: () => {
      calls += 1
      return gate.promise
    },
    intervalMs: 1000,
    clock
  })

  polling.start()
  clock.fireTimers()
  assert.equal(calls, 1, '进行中的一轮不能被定时器重复触发')

  gate.resolve()
  await gate.promise
  await Promise.resolve()
  assert.equal(clock.timers.size, 1)
  polling.dispose()
  assert.equal(clock.timers.size, 0)
  assert.equal(clock.listeners.size, 0)
})

test('enabled 关闭时不取数，手动刷新仍复用同一节奏', async () => {
  const clock = new FakeClock()
  let enabled = false
  let calls = 0
  const polling = createVisibilityPolling({
    callback: () => {
      calls += 1
    },
    intervalMs: 1000,
    enabled: () => enabled,
    clock
  })

  polling.start()
  assert.equal(calls, 0)
  enabled = true
  polling.refresh()
  await flush()
  assert.equal(calls, 1)
  assert.equal(clock.timers.size, 1)
  polling.dispose()
})

test('回调耗时从间隔里扣除，不把请求耗时叠加到节拍', async () => {
  const clock = new FakeClock()
  let calls = 0
  const polling = createVisibilityPolling({
    callback: async () => {
      calls += 1
      clock.nowMs += 400
    },
    intervalMs: 1000,
    clock
  })

  polling.start()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(calls, 1)
  assert.equal([...clock.timers.values()][0].ms, 600)

  // 反例：请求耗时超过采集间隔时立即排下一轮，不能被减成负数。
  clock.timers.clear()
  clock.nowMs += 800
  const slow = createVisibilityPolling({
    callback: async () => {
      clock.nowMs += 1500
    },
    intervalMs: 1000,
    clock
  })
  slow.start()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal([...clock.timers.values()][0].ms, 0)
  polling.dispose()
  slow.dispose()
})

test('immediate=false 时首轮也等一个间隔', () => {
  const clock = new FakeClock()
  let calls = 0
  const polling = createVisibilityPolling({
    callback: () => {
      calls += 1
    },
    intervalMs: 500,
    immediate: false,
    clock
  })

  polling.start()
  assert.equal(calls, 0)
  clock.fireTimers()
  assert.equal(calls, 1)
  polling.dispose()
})

