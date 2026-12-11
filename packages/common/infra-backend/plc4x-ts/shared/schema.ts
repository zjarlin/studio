import { z } from "zod"

import { PLC_DATA_FORMATS } from "./byte-order.ts"
import { PLC_ERROR_CODES } from "./errors.ts"
import { PLC_QUALITIES } from "./quality.ts"
import { PLC_TAG_ACCESS } from "./tag.ts"
import { PLC_DATA_TYPES } from "./types.ts"

/**
 * 点表 / 连接参数 / 样本的 Zod schema。
 *
 * 这里是**唯一**的结构定义：后端配置校验、Elysia 路由入参、前端表单都从它派生。
 * 不要在别处再手写一遍 shape —— 两份定义漂移是这类系统最常见的故障源。
 */

export const PlcDataFormatSchema = z.enum(PLC_DATA_FORMATS)
export const PlcDataTypeSchema = z.enum(PLC_DATA_TYPES)
export const PlcTagAccessSchema = z.enum(PLC_TAG_ACCESS)
export const PlcQualitySchema = z.enum(PLC_QUALITIES)
export const PlcErrorCodeSchema = z.enum(PLC_ERROR_CODES)

export const PlcTagSchema = z.object({
  id: z.string().min(1),
  address: z.string().min(1),
  dataType: PlcDataTypeSchema,
  length: z.number().int().positive().optional(),
  dataFormat: PlcDataFormatSchema.optional(),
  scale: z.number().optional(),
  bias: z.number().optional(),
  unit: z.string().optional(),
  stringReverse: z.boolean().optional(),
  access: PlcTagAccessSchema.optional(),
  description: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
})

/**
 * 连接参数。
 *
 * 三类传输各自只需要自己那几个字段，但**共用一张 schema**：
 * 前端只提交一次表单，按 `transport` 隐藏无关项即可；
 * 若拆成三个 schema 的 union，Eden 的推导会退化成 `unknown`。
 */
export const PlcConnectOptionsSchema = z.object({
  /** 连接名，日志与注册表用。不写则按 `protocol://host:port` 生成。 */
  name: z.string().min(1).optional(),
  /** 驱动名，如 `modbus-tcp` / `siemens-s7-200smart` / `melsec-mc-tcp`。 */
  driver: z.string().min(1),
  /** TCP/UDP 目标。串口连接不需要。 */
  host: z.string().min(1).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  /** 串口路径，如 `/dev/ttyUSB0`、`COM3`。 */
  serialPath: z.string().min(1).optional(),
  baudRate: z.number().int().positive().default(9600),
  dataBits: z.union([z.literal(5), z.literal(6), z.literal(7), z.literal(8)]).default(8),
  stopBits: z.union([z.literal(1), z.literal(2)]).default(1),
  parity: z.enum(["none", "even", "odd"]).default("none"),
  /** 站号默认值（Modbus / 无协议串口的从站）。 */
  station: z.number().int().min(0).max(255).optional(),
  /** 地址是否零基。默认 true（设备地址）。手册写法（40001）请在地址里显式写。 */
  zeroBased: z.boolean().default(true),
  dataFormat: PlcDataFormatSchema.optional(),
  /** 单次往返超时。 */
  timeoutMs: z.number().int().positive().default(3_000),
  /** 建链超时。 */
  connectTimeoutMs: z.number().int().positive().default(5_000),
  /** 读失败后是否自动重连（一次）。 */
  reconnect: z.boolean().default(true),
  /**
   * 协议自己的连接参数（与 URI query 同义）。
   *
   * 为什么扁平入口也要它：`connect(uri)` 才是规范入口，但迁移期有大量
   * 「配置对象写在代码里」的调用点。让它们只能挑协议的少数几个字段，
   * 就会重新长出一批 `rack` / `slot` / `networkNumber` 这样的顶层字段，
   * 又回到「给 S7 传 station 不报错也不生效」的老路。
   *
   * 键名与 `driver.connectionParameters[].name`（或别名）一致，值按同样的规则
   * 强类型校验 —— 未知键照样报错。
   */
  protocolParams: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  /**
   * 协议层认证（与 URI query 里的 `username` / `password` / `token` 同义）。
   *
   * 只有驱动声明 `supportsAuth: true` 才接受；其余协议给了会报错而不是静默丢弃 ——
   * 「配了密码就以为安全了」比一条明确报错危险得多。
   */
  auth: z
    .object({
      username: z.string().optional(),
      password: z.string().optional(),
      token: z.string().optional(),
    })
    .optional(),
  /** 初始点表。运行期也可以 `registerTags()`。 */
  tags: z.array(PlcTagSchema).default([]),
})

export type PlcConnectOptionsInput = z.input<typeof PlcConnectOptionsSchema>
export type PlcConnectOptions = z.output<typeof PlcConnectOptionsSchema>

export const PlcErrorInfoSchema = z.object({
  code: PlcErrorCodeSchema,
  message: z.string(),
  detail: z.record(z.string(), z.unknown()).optional(),
})

/**
 * 样本 schema。`value` 是 `unknown`：Zod 无法表达「随 `dataType` 变化的联合」，
 * 强类型由 `PlcSample<T>` 在编译期给出，运行时只保证形状。
 */
export const PlcSampleSchema = z.object({
  tagId: z.string().optional(),
  address: z.string(),
  dataType: PlcDataTypeSchema,
  value: z.unknown().optional(),
  quality: PlcQualitySchema,
  timestamp: z.string(),
  sourceTimestamp: z.string().optional(),
  error: PlcErrorInfoSchema.optional(),
})
