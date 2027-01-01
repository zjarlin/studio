/**
 * 可见性感知轮询的核心（无 Vue 依赖，便于 node:test 直接验证）。
 *
 * 规则：页面隐藏或组件停用时立即清掉定时器；恢复可见时补一次；上一轮还没结束
 * 就不排下一轮（避免慢接口把请求堆成雪崩）。`createVisibilityPolling` 只管节奏，
 * 取数逻辑留在调用方的 callback，避免为了测试把业务请求塞进公共包。
 */

const browserClock = {
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle),
  now: () => Date.now(),
  isHidden: () => typeof document !== 'undefined' && document.hidden,
  onVisibilityChange: (listener) => {
    if (typeof document === 'undefined') return () => {}
    document.addEventListener('visibilitychange', listener)
    return () => document.removeEventListener('visibilitychange', listener)
  }
}

/**
 * @param {object} options
 * @param {() => void | Promise<void>} options.callback 一轮取数
 * @param {number} options.intervalMs 相邻两轮之间的间隔
 * @param {() => boolean} [options.enabled] 额外开关（例如没有选中设备时不取数）
 * @param {boolean} [options.immediate] 默认 start 时立即跑一轮
 * @param {typeof browserClock} [options.clock] 测试注入的时钟/可见性源
 */
export function createVisibilityPolling(options) {
  const clock = options.clock ?? browserClock
  let timer
  let running = false
  let inFlight = false
  let disposed = false

  const clearTimer = () => {
    if (timer === undefined) return
    clock.clearTimer(timer)
    timer = undefined
  }

  const schedule = (delay = options.intervalMs) => {
    clearTimer()
    if (disposed || !running || clock.isHidden()) return
    timer = clock.setTimer(() => {
      timer = undefined
      void run()
    }, Math.max(0, delay))
  }

  const run = async () => {
    if (disposed || !running || clock.isHidden() || inFlight) return
    if (options.enabled && !options.enabled()) return
    inFlight = true
    const startedAt = clock.now?.() ?? Date.now()
    try {
      await options.callback()
    } finally {
      inFlight = false
      // 只有仍启用且可见才排下一轮；隐藏期间取数返回也不会续上定时器。
      if (!disposed && running && !clock.isHidden()) {
        // 按目标节拍排期：回调耗时从间隔里扣除，避免“间隔 + 请求耗时”把采集拖慢。
        const elapsed = Math.max(0, (clock.now?.() ?? Date.now()) - startedAt)
        schedule(Math.max(0, options.intervalMs - elapsed))
      }
    }
  }

  const start = () => {
    if (disposed || running) return
    running = true
    if (options.immediate === false) schedule()
    else void run()
  }

  const stop = () => {
    running = false
    clearTimer()
  }

  /** 手动触发一轮（例如切换选中项后立即刷新），与自动节奏共用同一套防重叠。 */
  const refresh = () => {
    void run()
  }

  const offVisibility = clock.onVisibilityChange(() => {
    if (clock.isHidden()) clearTimer()
    else if (running) void run()
  })

  const dispose = () => {
    if (disposed) return
    disposed = true
    stop()
    offVisibility()
  }

  return { start, stop, refresh, dispose }
}
