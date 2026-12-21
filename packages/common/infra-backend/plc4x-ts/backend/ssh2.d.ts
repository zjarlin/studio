// ssh2 是可选运行时依赖，包内只声明传输层实际使用的最小表面，避免引入整套类型包。
declare module "ssh2" {
  export class Client {
    on(event: string, listener: (...args: unknown[]) => void): unknown
    connect(config: Record<string, unknown>): void
    end(): void
    forwardOut(
      srcIP: string,
      srcPort: number,
      dstIP: string,
      dstPort: number,
      callback: (error: Error | undefined, channel: import("./ssh-tunnel.ts").SshTunnelStream) => void,
    ): void
  }
}
