import { PlcError } from "../shared/errors.ts"
import type { PlcDriver, PlcDriverDescriptor } from "./contract.ts"

/**
 * 同名驱动的一条注册记录。
 *
 * **必须是栈，不能是「单值 + previous 快照」**：快照式回退会让后注册者的 disposer
 * 把已卸载的前一个驱动**复活**，而且再没人能回收它（静默泄漏，`inspect()` 也看不出）。
 * 这与 `packages/db` 的模型注册表是同一个坑，处理方式保持一致。
 */
interface DriverEntry {
  readonly driver: PlcDriver
  readonly token: symbol
}

export class DriverRegistry {
  private readonly stacks = new Map<string, DriverEntry[]>()

  /**
   * 注册驱动。同名后注册者生效（压在上层），返回的退订函数**只摘自己**，
   * 卸载后自动回落到下一层；与卸载顺序无关。
   */
  register(driver: PlcDriver): () => void {
    const entry: DriverEntry = { driver, token: Symbol(driver.protocol) }
    const stack = this.stacks.get(driver.protocol)
    if (stack === undefined) this.stacks.set(driver.protocol, [entry])
    else stack.push(entry)
    return () => {
      const current = this.stacks.get(driver.protocol)
      if (current === undefined) return
      const index = current.findIndex((candidate) => candidate.token === entry.token)
      if (index < 0) return
      current.splice(index, 1)
      if (current.length === 0) this.stacks.delete(driver.protocol)
    }
  }

  resolve(protocol: string): PlcDriver | undefined {
    const stack = this.stacks.get(protocol)
    return stack?.[stack.length - 1]?.driver
  }

  require(protocol: string): PlcDriver {
    const driver = this.resolve(protocol)
    if (driver === undefined) {
      throw new PlcError({
        code: "UNSUPPORTED_OPERATION",
        message: `未注册的 PLC 协议：${protocol}`,
        detail: { protocol, available: this.names() },
      })
    }
    return driver
  }

  /**
   * 当前**生效**的驱动本体（每个协议取栈顶），按协议名排序。
   *
   * 为什么要有它：界面目录（协议下拉、连接参数表单）不能 `import { BUILTIN_DRIVERS }` ——
   * 那是常量表，拿不到运行期 `plc.register()` 注册的扩展驱动，于是「装了扩展驱动、
   * 界面上选不到」。目录必须从容器读。
   */
  effective(): PlcDriver[] {
    return [...this.stacks.keys()]
      .sort()
      .map((protocol) => this.require(protocol))
  }

  /** 当前生效的协议名（不含被上层遮蔽的同名实现）。 */
  names(): string[] {
    return [...this.stacks.keys()].sort()
  }

  /** 全部注册项（含被遮蔽的），排查「谁压了谁」用。 */
  inspect(): Array<{ protocol: string; depth: number }> {
    return [...this.stacks.entries()].map(([protocol, stack]) => ({
      protocol,
      depth: stack.length,
    }))
  }
}

/**
 * 一个驱动本体 → 可序列化声明。
 *
 * **必须是唯一实现**：`Plc4x.describeDrivers()` 与纯函数入口
 * `describeDriverRegistry()/describeDriverOf()` 都调它。早先这段映射只有一份、
 * 写在 `describeDrivers()` 的箭头函数里，于是想在「没有 Cordis 上下文」的地方
 * （接口文档生成、静态目录快照、单测夹具）拿到同一份声明就只能抄一遍 ——
 * 抄出来的第二份迟早漏掉新加的那一位（`connectionHandshake` 就是这么漏的），
 * 而症状是「界面上的目录与实际驱动能力不一致」，没有任何报错。
 */
export function describeDriver(driver: PlcDriver): PlcDriverDescriptor {
  return {
    protocol: driver.protocol,
    transportKind: driver.transportKind,
    ...(driver.defaultPort === undefined ? {} : { defaultPort: driver.defaultPort }),
    defaultDataFormat: driver.defaultDataFormat,
    capabilities: driver.capabilities,
    connectionParameters: driver.connectionParameters ?? [],
    // 空数组而不是 `undefined`：目录侧直接 `includes()`，少一次可选链，
    // 也避免「声明了但为空」与「没声明」在序列化后变成两种形状。
    connectionParameterExclusions: [...(driver.connectionParameterExclusions ?? [])],
    supportsAuth: driver.supportsAuth === true,
    connectionHandshake: driver.connectionHandshake === true,
  }
}

/**
 * 驱动清单 → 声明清单（按协议名排序，同协议取**最后**一份）。
 *
 * 与 {@link DriverRegistry.effective} 同口径，但不依赖 Cordis：宿主在
 * 「还没装 `Plc4x` 服务」的时刻（装配前的接口文档快照、构建期校验）也要能拿到目录。
 * 传进来的清单若含同协议两份，后者生效 —— 与注册表「后注册者压栈顶」一致。
 */
export function describeDriverRegistry(
  drivers: readonly PlcDriver[],
): PlcDriverDescriptor[] {
  const byProtocol = new Map<string, PlcDriver>()
  for (const driver of drivers) byProtocol.set(driver.protocol, driver)
  return [...byProtocol.keys()].sort().map((protocol) => describeDriver(byProtocol.get(protocol) as PlcDriver))
}
