/**
 * 一个串口设备（`listSerialPorts()` 的枚举结果）。
 *
 * 形状对齐 `serialport` 的 `PortInfo`：只留界面选口 / 排障真正要用的字段，
 * 缺失的字段**整个键不出现**（而不是 `undefined`），宿主可以直接 JSON 给前端。
 *
 * - `path`：打开端口时要填的那个字符串（Windows `COM3`、macOS `/dev/cu.*`）；
 * - `vendorId` / `productId`：USB 转串口才有，多个同型号设备时靠它区分；
 * - `serialNumber`：同型号多设备时最稳的区分方式（若驱动上报了）；
 * - `pnpId` / `locationId`：插口位置标识，随平台不同，仅展示用。
 */
export interface SerialPortInfo {
  readonly path: string
  readonly manufacturer?: string
  readonly serialNumber?: string
  readonly pnpId?: string
  readonly locationId?: string
  readonly productId?: string
  readonly vendorId?: string
}
