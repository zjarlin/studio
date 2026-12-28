import { createServer, type Server, type Socket } from 'node:net'

import type { InboundFrameDecoder } from '../../shared/inbound/index.ts'

export interface InboundConnection {
  readonly id: string
  readonly remoteAddress: string
  write(bytes: Uint8Array): Promise<void>
  close(): void
}

export interface InboundListenOptions {
  readonly host?: string
  readonly port: number
  createDecoder(): InboundFrameDecoder
  onOpen?(connection: InboundConnection): void
  onFrame(connection: InboundConnection, frame: Uint8Array): void | Promise<void>
  onClose?(connection: InboundConnection): void
  onError?(error: Error, connection?: InboundConnection): void
}

interface LiveSocket {
  readonly socket: Socket
  readonly decoder: InboundFrameDecoder
  readonly connection: InboundConnection
}

/** 通用入站 TCP。协议差异只在 createDecoder 与 onFrame 里。 */
export class InboundTcpServer {
  private server: Server | undefined
  private readonly live = new Map<string, LiveSocket>()
  private sequence = 0

  constructor(private readonly options: InboundListenOptions) {}

  get port(): number {
    const address = this.server?.address()
    return address && typeof address === 'object' ? address.port : this.options.port
  }

  connection(id: string): InboundConnection | undefined {
    return this.live.get(id)?.connection
  }

  connections(): readonly InboundConnection[] {
    return [...this.live.values()].map((item) => item.connection)
  }

  listen(): Promise<void> {
    if (this.server) return Promise.resolve()
    const server = createServer((socket) => this.accept(socket))
    this.server = server
    return new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.options.port, this.options.host ?? '0.0.0.0', () => {
        server.off('error', reject)
        resolve()
      })
    })
  }

  close(): Promise<void> {
    for (const item of this.live.values()) item.socket.destroy()
    this.live.clear()
    const server = this.server
    this.server = undefined
    if (!server) return Promise.resolve()
    return new Promise((resolve) => server.close(() => resolve()))
  }

  private accept(socket: Socket): void {
    const id = `in-${++this.sequence}`
    const decoder = this.options.createDecoder()
    const connection: InboundConnection = {
      id,
      remoteAddress: socket.remoteAddress ?? '',
      write: (bytes) => new Promise((resolve, reject) => {
        socket.write(bytes, (error) => (error ? reject(error) : resolve()))
      }),
      close: () => socket.destroy(),
    }
    this.live.set(id, { socket, decoder, connection })
    this.options.onOpen?.(connection)
    socket.on('data', (chunk) => {
      const frames = decoder.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk))
      for (const frame of frames) {
        Promise.resolve(this.options.onFrame(connection, frame)).catch((error: unknown) => {
          this.options.onError?.(error instanceof Error ? error : new Error(String(error)), connection)
        })
      }
    })
    socket.on('error', (error) => this.options.onError?.(error, connection))
    socket.on('close', () => {
      this.live.delete(id)
      this.options.onClose?.(connection)
    })
  }
}
