/// <reference path="./serialport.d.ts" />
import { PlcError } from "../shared/errors.ts"
import type { SerialPortInfo } from "../shared/serial.ts"

/** 返回 `serialport` 的 `PortInfo[]` 的那一步；抽出来是为了让本函数不装原生绑定也能测。 */
export type SerialPortLister = () => Promise<readonly SerialPortInfo[]>

async function listViaSerialport(): Promise<readonly SerialPortInfo[]> {
  let module: { SerialPort: { list(): Promise<readonly SerialPortInfo[]> } }
  try {
    module = (await import("serialport")) as unknown as typeof module
  } catch (error) {
    throw new PlcError({
      code: "UNSUPPORTED_OPERATION",
      message: "列出串口需要安装可选依赖 serialport：bun add serialport",
      cause: error,
    })
  }
  return await module.SerialPort.list()
}

/**
 * 枚举本机串口。
 *
 * 枚举本身不自己实现（不读 `/dev`、不扫注册表）：直接用可选依赖 `serialport` 的
 * `SerialPort.list()`，它带 Windows / macOS 的原生绑定。这里只做两件事：
 * 懒加载（没装 `serialport` 时只在调用本函数才报错）、把 `PortInfo` 收敛成
 * {@link SerialPortInfo}（丢掉空的/缺的字段）。
 */
export async function listSerialPorts(
  list: SerialPortLister = listViaSerialport,
): Promise<SerialPortInfo[]> {
  const out: SerialPortInfo[] = []
  for (const port of await list()) {
    if (typeof port?.path !== "string" || port.path === "") continue
    out.push({
      path: port.path,
      ...(port.manufacturer ? { manufacturer: port.manufacturer } : {}),
      ...(port.serialNumber ? { serialNumber: port.serialNumber } : {}),
      ...(port.pnpId ? { pnpId: port.pnpId } : {}),
      ...(port.locationId ? { locationId: port.locationId } : {}),
      ...(port.productId ? { productId: port.productId } : {}),
      ...(port.vendorId ? { vendorId: port.vendorId } : {}),
    })
  }
  return out
}
