/**
 * 串行锁：PLC 的「一问一答」不允许并发。
 *
 * 为什么不是信号量：Modbus/S7/FINS 的会话都靠事务号或「上一条的响应」对齐，
 * 并发两条请求会让响应串台。上游用 `CommunicationLock` + 请求队列解决同一问题，
 * 这里收紧成 FIFO 互斥 —— 少一个可配项，就少一种「偶发串包」。
 */
export class AsyncLock {
  private tail: Promise<void> = Promise.resolve()
  private waiting = 0

  /** 当前排队（含正在执行）的数量。日志与单测用。 */
  get depth(): number {
    return this.waiting
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    this.waiting += 1
    const previous = this.tail
    let release: () => void = () => {}
    this.tail = new Promise<void>((resolve) => {
      release = resolve
    })
    try {
      await previous
      return await task()
    } finally {
      this.waiting -= 1
      release()
    }
  }
}
