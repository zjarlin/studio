import type {
  DeviceCollectionBatch,
  DeviceCollectionHooks,
  DeviceCollectionSpi
} from '../../shared/index.ts'

/**
 * 采集 SPI → 页面/外部钩子的唯一桥。
 *
 * 只用一次 `spi.subscribe()`：页面刷新与消费方 `onCollected` 共用同一条回调链，
 * 不会出现「页面刷了两次」「钩子漏了一批」这类双订阅问题。回调异常只报告，不向
 * 采集侧抛出 —— 采集循环不能因为一个 UI 监听器失败而停摆。
 */
export class CollectionBridge {
  private readonly listeners = new Set<() => void>()
  private off: (() => void) | undefined
  private disposed = false

  constructor(
    private readonly spi: DeviceCollectionSpi,
    private readonly hooks: DeviceCollectionHooks = {}
  ) {}

  /** 是否有实时订阅能力。`start()` 之后才可信。 */
  get live(): boolean {
    return this.off !== undefined
  }

  start(): void {
    if (this.off || this.disposed) return
    try {
      const off = this.spi.subscribe?.((batch) => this.handle(batch))
      this.off = typeof off === 'function' ? off : undefined
    } catch (error) {
      this.report(error)
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    try {
      this.off?.()
    } catch {
      // 退订失败不能阻止卸载；连接级清理由 `spi.close()` 负责。
    }
    this.off = undefined
    this.listeners.clear()
  }

  private async handle(batch: DeviceCollectionBatch): Promise<void> {
    if (this.disposed) return
    try {
      await this.hooks.onCollected?.(batch)
    } catch (error) {
      this.report(error)
    }
    for (const listener of [...this.listeners]) {
      try {
        listener()
      } catch (error) {
        this.report(error)
      }
    }
  }

  private report(error: unknown): void {
    if (this.hooks.onCollectionError) {
      this.hooks.onCollectionError(error)
      return
    }
    console.error('[iot-data] 设备采集回调失败', error)
  }
}
