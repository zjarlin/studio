/**
 * `serialport` 是**可选 peer 依赖**（只有串口驱动需要）。
 *
 * 不装 `@types/serialport`、也不把它写进 dependencies：本包要在没有串口的环境中
 * 正常类型检查与运行。这里只声明我们真正用到的成员，多声明一个字都是负担。
 */
declare module "serialport" {
  export interface SerialPortOptions {
    readonly path: string
    readonly baudRate: number
    readonly dataBits?: 5 | 6 | 7 | 8
    readonly stopBits?: 1 | 1.5 | 2
    readonly parity?: "none" | "even" | "odd" | "mark" | "space"
    readonly autoOpen?: boolean
  }

  export interface PortInfo {
    readonly path: string
    readonly manufacturer?: string
    readonly serialNumber?: string
    readonly pnpId?: string
    readonly locationId?: string
    readonly productId?: string
    readonly vendorId?: string
  }

  export class SerialPort {
    /** 枚举本机串口（Windows / macOS 由绑定各自实现）。 */
    static list(): Promise<PortInfo[]>
    constructor(options: SerialPortOptions)
    open(callback: (error?: Error | null) => void): void
    close(callback: (error?: Error | null) => void): void
    write(data: Uint8Array, callback?: (error?: Error | null) => void): boolean
    on(event: "data", listener: (chunk: Uint8Array) => void): void
    off(event: "data", listener: (chunk: Uint8Array) => void): void
    on(event: "error", listener: (error: Error) => void): void
    off(event: "error", listener: (error: Error) => void): void
    on(event: "close", listener: () => void): void
    off(event: "close", listener: () => void): void
  }
}
