/**
 * 统一协议运行时的**一问一答（寄存器）**半边。
 *
 * 统一入口里所有协议都是 `DeviceClient`：订阅型协议包自己实现（MQTT / OPC UA /
 * IEC104），一问一答的寄存器协议（Modbus / S7 / MC / FINS …）由 plc4x-ts 的
 * `Plc4x` + `PlcDriver` 提供。这里把 `Plc4x` 包成一个 `DeviceClient` 注册进同一个
 * `DeviceClientRuntime`——采集、试读、指令只认一套会话表，不再按协议分两条运行时。
 *
 * 为什么文件放 `backend/` 一层：`Plc4x` 是 Cordis 服务（要 `ctx`），而 `PlcDriver`
 * 的地址换算（平台点位 → `PlcTag`）在业务侧有源码驱动，必须按连接注入；这里只提供
 * 「驱动表 → 一批 `DeviceClient`」的装配，不复制平台地址词汇。
 */
import { Context } from '@deepseek-ai/cordis'
import { Plc4x } from '@zjarlin/plc4x-ts'
import type { PlcDriver, PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import type { PlcTag } from '@zjarlin/plc4x-ts/shared'
import type { DeviceClient, DeviceConnectionLike, DeviceSession } from '../shared/contract.ts'
import { PlcDeviceSession } from './plc-adapter.ts'

/**
 * 平台点位地址 → `PlcTag` 的注入点。
 *
 * 业务侧（`iot-device`）手里有平台点位（读/写地址可能不同、源码驱动有自定义
 * `convertAddress`），一问一答的地址语法不能猜；这个端口把「一条连接的一个方向」
 * 交给业务换算成 `PlcTag`。
 */
export interface PlcAddressResolver {
  readonly tagOf: (connection: DeviceConnectionLike, address: string, direction: 'read' | 'write') => PlcTag | undefined
}

/** 一个挂着一问一答驱动的 `Plc4x` 服务及其驱动表。 */
export interface PlcDriverSource {
  readonly plc: Plc4x
  readonly drivers: readonly PlcDriver[]
}

/**
 * 把 `Plc4x` 的一个驱动翻译成 `DeviceClient`。
 *
 * `driverIds` 同时收 `protocol` 与 `plc4x:<protocol>`（平台目录里两种写法都存在，
 * 见 `driver-catalog.ts`）。会话按连接 URI 走 `plc.create(...)`：连接池里同一
 * 连接 id 会被 `DeviceClientRuntime` 按连接 id 管理，`Plc4x` 只负责「按 URI 装配
 * 驱动 + 惰性建链」。
 */
export function createPlcDriverClient(
  source: PlcDriverSource,
  driver: PlcDriver,
  addresses: PlcAddressResolver,
): DeviceClient {
  return {
    driverIds: [driver.protocol, `plc4x:${driver.protocol}`],
    createSession(connection: DeviceConnectionLike, timeoutMs: number): DeviceSession {
      const plcConnection = source.plc.createFromConnectionString(connection.connectionString, {
        name: connection.id ?? connection.name,
        tags: [],
      })
      return new PlcDeviceSession(connection, plcConnection, (conn, address, direction) => {
        const tag = addresses.tagOf(conn, address, direction)
        // 连接按 id 复用；新地址登记的 tag 要进连接的点表，`read(tagId)` 才认。
        if (tag !== undefined) plcConnection.registerTags([tag])
        return tag
      })
    },
  }
}

/**
 * 一个已经装配好的 `Plc4x`（内置驱动 + 运行期源码驱动）→ 每个驱动一个 `DeviceClient`。
 *
 * 不看 `driver.transportKind`：一条一问一答连接就是一个会话，读写语义与订阅型
 * 协议完全一致（`DeviceSession.read/write`），传输方式只是驱动内部的选择。
 */
export function createPlcDriverClients(
  source: PlcDriverSource,
  addresses: PlcAddressResolver,
): readonly DeviceClient[] {
  return source.drivers.map((driver) => createPlcDriverClient(source, driver, addresses))
}

/** 用默认配置起一个独立 `Plc4x`（只注册内置驱动），供不挂 Cordis 的调用方使用。 */
export async function openDefaultPlc4x(): Promise<{ readonly plc: Plc4x; readonly dispose: () => Promise<void> }> {
  const ctx = new Context()
  const fiber = await ctx.plugin(Plc4x, { enabled: [], timeoutMs: 3_000 })
  const plc = ctx.get('plc')
  if (plc === undefined) throw new Error('PLC 服务未就绪')
  return {
    plc,
    dispose: async () => {
      await fiber.dispose()
    },
  }
}

/** 一个 `Plc4x` 当前生效的驱动声明（界面目录与保存期校验共用的一份口径）。 */
export function plcDriverDescriptors(plc: Plc4x): readonly PlcDriverDescriptor[] {
  return plc.describeDrivers()
}
