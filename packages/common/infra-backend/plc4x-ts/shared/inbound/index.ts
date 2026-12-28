/**
 * 入站长连接的浏览器安全半边：只有分帧契约，不含 socket。
 *
 * 消防网关是现场设备拨入平台。这里只定义「字节流 → 完整帧」的形状，
 * 监听与连接表在 `backend/inbound`。
 */

/** 把 TCP 字节流切成完整帧。实现必须能处理粘包、拆包和坏字节重同步。 */
export interface InboundFrameDecoder {
  push(chunk: Uint8Array): readonly Uint8Array[]
  reset(): void
}
