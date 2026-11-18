import { PlcError } from "../shared/errors.ts"
import type { PlcDriver } from "./contract.ts"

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
