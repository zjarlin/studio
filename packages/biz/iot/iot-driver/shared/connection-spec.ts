/**
 * 「一条现场连接」里**驱动映射真正需要**的那几个字段。
 *
 * ## 为什么要一份比 `ConnectionConfiguration` 更小的类型
 *
 * `connectionOptionsOf()` 只读 `driverId` / `protocolCode` / `connectionString` /
 * `timeoutMillis` / `id` / `name` 六项，从来不看 `intervalMillis` / `enabled` ——
 * 后两者是**采集调度**的事，属于装配域。
 *
 * 迁移前这个函数直接收 `iot-assembly` 的 `ConnectionConfiguration`，于是驱动包
 * 为了一个形参反向依赖装配包（`iot-driver → iot-assembly`），而装配包又依赖驱动包
 * 的目录（`iot-assembly → iot-driver`）—— 一个两包互指的环。结构类型断在这里：
 * 装配侧传 `ConnectionConfiguration` 进来（它有更多字段，结构上可赋值），
 * 驱动侧只承诺读这六项。
 *
 * ## 为什么不是 `Pick<ConnectionConfiguration, …>`
 *
 * `Pick` 仍然需要 import 那个类型。这份类型必须能在**没有装配包**的进程里成立
 * （worker 只装装配包，但驱动包的独立用例、以及将来「只装驱动包」的宿主也要能编译）。
 */
export interface PlcConnectionSpec {
  /** 连接的稳定标识；缺省时用 `name`（`ClientRuntime` 的连接池键）。 */
  readonly id?: string | undefined
  readonly name: string
  /** 平台协议码（`MODBUS_TCP` / `S7`）；驱动别名解析会用它兜底。 */
  readonly protocolCode: string
  /** 平台驱动标识（`plc4x:siemens-s7-200smart` / `fins`）；解析的**首要**输入。 */
  readonly driverId: string
  /** Kotlin 时期的 PLC4X 风格连接串，形如 `s7:cotp://10.0.0.5:102?cotp.remote-rack=0`。 */
  readonly connectionString: string
  /** 平台连接超时（毫秒）；连接串里显式写了 `request-timeout-ms` 时以后者为准。 */
  readonly timeoutMillis: number
}
