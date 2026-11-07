// 多进程/多线程机制（白皮书 §5.2.2）：集成开发环境、数据库核心、设备采集模块、客户端、
// 网络服务器与对外接口均为独立进程，各自运行在独立地址空间；每个进程再采用多个线程。
// 一个进程的错误不影响其它进程，各进程功能单一、支持分布式部署。内核只做进程/线程编排、
// 故障隔离与监督重启判定，纯计算，不接触 DOM、真实进程与后端。

/** 六个独立进程：功能单一、地址空间相互隔离。 */
export const PROCESS_KINDS = {
  IDE: 'IDE', // 集成开发环境
  DATABASE: 'DATABASE', // 数据库核心
  COLLECTION: 'COLLECTION', // 设备采集模块
  CLIENT: 'CLIENT', // 客户端
  NETWORK: 'NETWORK', // 网络服务器
  EXTERNAL: 'EXTERNAL' // 对外接口
}

/** 进程状态：运行、降级（部分线程失败）、停止、崩溃。 */
export const PROCESS_STATES = { RUNNING: 'RUNNING', DEGRADED: 'DEGRADED', STOPPED: 'STOPPED', CRASHED: 'CRASHED' }

const KIND_SET = new Set(Object.values(PROCESS_KINDS))

/**
 * 创建多进程编排器。
 * @param options.maxRestarts 单个进程的最大自动重启次数，超过即判为持续故障（默认 3）。
 * @param options.clock 取当前时间的函数，便于测试注入。
 */
export function createProcessModel(options = {}) {
  const maxRestarts = Number(options.maxRestarts ?? 3)
  if (!Number.isInteger(maxRestarts) || maxRestarts < 0) throw new Error('最大重启次数必须是非负整数')
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now()

  // 进程表：kind → { kind, addressSpace, threads, state, restarts, lastFault, startedAt }
  const processes = new Map()
  // 事件流（监督与故障隔离的可观测记录）。
  const events = []

  const record = (type, kind, detail) => {
    const event = { at: clock(), type, kind, detail: detail ?? null }
    events.push(event)
    return event
  }

  return {
    /**
     * 启动一个独立进程及其线程池。每个进程获得独立地址空间标识。
     * @param kind 进程类型；@param threads 线程数（至少 1）
     */
    start(kind, threads = 1) {
      requireKind(kind)
      const count = Number(threads)
      if (!Number.isInteger(count) || count < 1) throw new Error('线程数必须是正整数')
      if (processes.has(kind)) throw new Error(`进程已启动：${kind}`)
      const process = {
        kind,
        // 独立地址空间：以进程类型命名，进程之间不共享内存。
        addressSpace: `as:${kind.toLowerCase()}`,
        threads: Array.from({ length: count }, (_, index) => ({ id: `${kind}#${index}`, busy: false })),
        state: PROCESS_STATES.RUNNING,
        restarts: 0,
        lastFault: null,
        startedAt: clock()
      }
      processes.set(kind, process)
      record('START', kind, { threads: count })
      return snapshot(process)
    },

    /** 停止进程（正常下线，不影响其它进程）。 */
    stop(kind) {
      const process = requireProcess(processes, kind)
      process.state = PROCESS_STATES.STOPPED
      record('STOP', kind)
      return snapshot(process)
    },

    /**
     * 标记某进程的一个线程发生故障。
     * 线程级故障在进程内隔离：其余线程继续工作，进程降级而非崩溃。
     * @returns { isolated: true, process }
     */
    threadFault(kind, threadId) {
      const process = requireProcess(processes, kind)
      const thread = process.threads.find((item) => item.id === threadId)
      if (!thread) throw new Error(`线程不存在：${threadId}`)
      thread.busy = false
      thread.failed = true
      process.lastFault = { scope: 'thread', threadId, at: clock() }
      const active = process.threads.filter((item) => !item.failed).length
      // 只要还有可用线程，进程降级但仍在服务。
      process.state = active > 0 ? PROCESS_STATES.DEGRADED : PROCESS_STATES.CRASHED
      record('THREAD_FAULT', kind, { threadId, active })
      return { isolated: true, process: snapshot(process) }
    },

    /**
     * 标记整个进程崩溃。进程级故障被地址空间隔离：其它进程状态保持不变。
     * @returns { isolated, affected }：affected 仅含该进程自身。
     */
    processFault(kind) {
      const process = requireProcess(processes, kind)
      process.state = PROCESS_STATES.CRASHED
      process.lastFault = { scope: 'process', at: clock() }
      record('PROCESS_FAULT', kind)
      const affected = [kind]
      return { isolated: otherProcessesHealthy(processes, kind), affected }
    },

    /**
     * 监督重启：崩溃的进程在重启次数内可自动拉起，超过阈值则判定持续故障、不再重启。
     * @returns { restarted, reason, process }
     */
    supervise(kind) {
      const process = requireProcess(processes, kind)
      if (process.state !== PROCESS_STATES.CRASHED) return { restarted: false, reason: '进程未崩溃', process: snapshot(process) }
      if (process.restarts >= maxRestarts) {
        record('GIVE_UP', kind, { restarts: process.restarts })
        return { restarted: false, reason: `重启次数已达上限 ${maxRestarts}`, process: snapshot(process) }
      }
      process.restarts += 1
      process.state = PROCESS_STATES.RUNNING
      process.threads.forEach((thread) => {
        thread.failed = false
      })
      record('RESTART', kind, { attempt: process.restarts })
      return { restarted: true, reason: '', process: snapshot(process) }
    },

    /**
     * 把任务分配给某进程内最空闲的线程：进程内多线程并行、充分利用资源。
     * @returns { threadId, accepted }
     */
    dispatch(kind, task = null) {
      const process = requireProcess(processes, kind)
      if (process.state === PROCESS_STATES.CRASHED || process.state === PROCESS_STATES.STOPPED) {
        return { threadId: null, accepted: false, reason: `进程不可用：${process.state}` }
      }
      const available = process.threads.filter((thread) => !thread.failed && !thread.busy)
      if (available.length === 0) return { threadId: null, accepted: false, reason: '全部线程繁忙' }
      const thread = available[0]
      thread.busy = true
      thread.task = task
      record('DISPATCH', kind, { threadId: thread.id, task })
      return { threadId: thread.id, accepted: true, reason: '' }
    },

    /** 释放线程（任务完成）。 */
    release(kind, threadId) {
      const process = requireProcess(processes, kind)
      const thread = process.threads.find((item) => item.id === threadId)
      if (!thread) throw new Error(`线程不存在：${threadId}`)
      thread.busy = false
      thread.task = null
      if (process.state === PROCESS_STATES.DEGRADED && process.threads.some((item) => !item.failed)) {
        process.state = PROCESS_STATES.RUNNING
      }
      return snapshot(process)
    },

    /** 所有进程的状态快照。 */
    status() {
      return Object.values(PROCESS_KINDS).map((kind) => (processes.has(kind) ? snapshot(processes.get(kind)) : { kind, state: 'ABSENT', threads: [], restarts: 0 }))
    },

    /** 当前可用（在服务）的进程列表。 */
    available() {
      return Object.values(PROCESS_KINDS).filter((kind) => {
        const process = processes.get(kind)
        return process && (process.state === PROCESS_STATES.RUNNING || process.state === PROCESS_STATES.DEGRADED)
      })
    },

    /** 事件流（监督与隔离的可观测记录）。 */
    events() {
      return events.map((event) => ({ ...event }))
    }
  }
}

/** 除指定进程外的其它进程是否全部健康：用于判定故障是否被隔离。 */
export function otherProcessesHealthy(processes, kind) {
  for (const [key, process] of processes) {
    if (key === kind) continue
    if (process.state === PROCESS_STATES.CRASHED || process.state === PROCESS_STATES.STOPPED) return false
  }
  return true
}

/**
 * 校验部署拓扑：各进程功能单一，线程数在合理区间，且每个进程都有独立地址空间。
 */
export function validateTopology(topology) {
  const seenAddressSpaces = new Set()
  for (const item of topology ?? []) {
    requireKind(item?.kind)
    const threads = Number(item?.threads ?? 1)
    if (!Number.isInteger(threads) || threads < 1) throw new Error(`进程 ${item.kind} 的线程数非法：${item.threads}`)
    const addressSpace = item.addressSpace ?? `as:${String(item.kind).toLowerCase()}`
    if (seenAddressSpaces.has(addressSpace)) throw new Error(`地址空间重复：${addressSpace}`)
    seenAddressSpaces.add(addressSpace)
  }
  return true
}

function snapshot(process) {
  return {
    kind: process.kind,
    addressSpace: process.addressSpace,
    state: process.state,
    restarts: process.restarts,
    threads: process.threads.map((thread) => ({ id: thread.id, busy: thread.busy, failed: Boolean(thread.failed) })),
    lastFault: process.lastFault
  }
}

function requireKind(kind) {
  if (!KIND_SET.has(kind)) throw new Error(`未知进程类型：${kind}`)
}

function requireProcess(processes, kind) {
  requireKind(kind)
  const process = processes.get(kind)
  if (!process) throw new Error(`进程未启动：${kind}`)
  return process
}
