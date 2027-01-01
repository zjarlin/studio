/** 入站帧缓冲：把 TCP 字节流攒齐，供分帧器按帧头/长度切片。不含校验语义。 */
export class ByteQueue {
  private buffer = new Uint8Array(0)

  push(chunk: Uint8Array): void {
    const next = new Uint8Array(this.buffer.length + chunk.length)
    next.set(this.buffer, 0)
    next.set(chunk, this.buffer.length)
    this.buffer = next
  }

  get size(): number {
    return this.buffer.length
  }

  /** 读取开头最多 length 字节，不消费。 */
  peek(length: number): Uint8Array {
    return this.buffer.subarray(0, Math.min(length, this.buffer.length))
  }

  /** 取出并消费 length 字节。 */
  take(length: number): Uint8Array {
    const frame = this.buffer.slice(0, length)
    this.buffer = this.buffer.slice(length)
    return frame
  }

  /** 丢弃开头 length 字节，用于坏字节重同步。 */
  drop(length: number): void {
    this.buffer = this.buffer.slice(length)
  }

  clear(): void {
    this.buffer = new Uint8Array(0)
  }
}
