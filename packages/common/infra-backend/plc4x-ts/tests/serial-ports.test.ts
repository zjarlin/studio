import { describe, expect, test } from "bun:test"

import { listSerialPorts } from "../backend/serial-ports.ts"

/**
 * 串口枚举的真实实现走可选依赖 `serialport`（CI 没装、也没有串口设备），
 * 这里注入 `SerialPort.list()` 的返回值，断言归一化只留有用字段。
 */
const listed = [
  {
    path: "COM3",
    manufacturer: "FTDI",
    serialNumber: "A123",
    pnpId: undefined,
    locationId: "",
    productId: "6001",
    vendorId: "0403",
  },
  { path: "/dev/cu.usbserial-1410", manufacturer: "FTDI" },
  { path: "" },
]

describe("listSerialPorts", () => {
  test("字段对齐 PortInfo 且不带空键，空路径的条目被丢弃", async () => {
    const ports = await listSerialPorts(async () => listed)
    expect(ports).toEqual([
      {
        path: "COM3",
        manufacturer: "FTDI",
        serialNumber: "A123",
        productId: "6001",
        vendorId: "0403",
      },
      { path: "/dev/cu.usbserial-1410", manufacturer: "FTDI" },
    ])
    expect("pnpId" in ports[0]!).toBe(false)
    expect("locationId" in ports[0]!).toBe(false)
  })
})
