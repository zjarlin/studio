/**
 * 驱动目录的**契约对象**：协议描述、编解码能力、以及它们共用的 schema 形状。
 *
 * ## 为什么这四份类型住在驱动包而不是装配包
 *
 * 它们的生产者在驱动域（`backend/catalog/*`：驱动声明 → 下拉项，静态能力清单），
 * 消费者在两侧：装配工作台（选协议、填连接参数、渲染地址提示）与驱动插件页。
 * 早先它们定义在 `iot-assembly/shared/index.ts`，于是 `iot-driver` 的目录得反过来
 * 依赖装配包才能拿到自己的返回类型 —— 依赖方向反了，而症状是「拆包时到处需要
 * 反向 import」，不是任何一个编译错误。
 *
 * `iot-assembly` 现在从 `@zjarlin/iot-driver-ui/shared` 再导出这几份，装配侧代码
 * 一行不用改（`shared/index.ts` 里那几行 `export type { … } from`）。
 *
 * ## 为什么 `options` 里没有 `kind`
 *
 * 连接参数的类型词表是 `BOOLEAN / INTEGER / STRING / LONG` 四个**渲染词**，由
 * `plc4x-ts` 的 `PlcParameterSpec.kind`（`bool / int / hex / string`）映射而来。
 * 页面只按这四个词决定控件，库的词表不进契约 —— 库换词表时页面不该跟着改。
 */

/**
 * 一条设备协议（界面下拉的一项）。
 *
 * `code` 是协议自己的名字，`driverId` 是**驱动实现**的标识（`plc4x:s7`、`mqtt`）：
 * 一个 code 可能对应多个实现（新旧驱动并存），两者不能合并成一个字段。
 */
export interface DriverDescriptor {
  code: string
  name: string
  driverId: string
  operations: string[]
  // descriptor() 工厂会把可选示例参数原样透传，可能是显式 undefined。
  connectionExample?: string | undefined
  addressExample?: string | undefined
  transports?: string[]
  defaultTransport?: string
  subscriptionBased?: boolean
  options: DriverOption[]
}

/**
 * 一条连接参数的**渲染说明**（`DriverDescriptor.options` 的一项）。
 *
 * ## 为什么这些字段必须从库声明里搬过来
 *
 * 页面渲染一张参数表单要回答五件事：叫什么（`title`）、什么控件（`type`）、
 * 能不能空（`required`）、**填多少算合法**（`min` / `max` / `enums`）、默认给什么
 * （`defaultValue`）。前四件里，第三和第五件由 `plc4x-ts` 的 `PlcParameterSpec`
 * 权威定义（`min` / `max` / `values` / `default`）。
 *
 * 早先这份契约只搬了前三件，于是页面只能把区间**写死在组件里**：
 * `ConnectionOptions.vue` 里那句 `option.name === 'unit-id' ? 0 : 1` 就是那么来的。
 * 症状不是报错，是「库把 `pdu-size` 的合法区间定成 64..4096，页面却允许填 1，
 * 保存时在 worker 侧报错」—— 而用户在界面上看不到任何红字。
 *
 * `min` / `max` / `enums` 是**可选**的：不是每条参数都有区间（`host` 这种字符串没有）。
 * 缺省表示「页面不拦」，不等于「任何值都合法」—— 最终判定仍只在
 * `parsePlcUri()` 一处，页面拦得松只会晚一点报错，不会悄悄写错。
 */
export interface DriverOption {
  /** URI query 里的规范名（`unit-id` / `pdu-size`）。 */
  name: string
  /** 渲染词：`BOOLEAN` / `INTEGER` / `LONG` / `STRING`。 */
  type: string
  required: boolean
  defaultValue?: string
  description?: string
  secret: boolean
  /** 该参数只在某种传输下出现（串口四项）；缺省表示与传输无关。 */
  transport?: string
  /** 来自库声明的中文标题；页面优先用它，缺省回落到 i18n 或键名。 */
  title?: string
  /** 数值区间的下界 / 上界（含）。 */
  min?: number
  max?: number
  /** 枚举取值域（`parity` 的 `none/even/odd`）。 */
  enums?: string[]
}

/**
 * single = 一卡一属性；batch = 编号区间批量；
 * device = 按来源设备放行整台设备的所有属性；passthrough = 整包透传，仅靠物模型白名单。
 */
export type MappingMode = 'single' | 'batch' | 'device' | 'passthrough'

/**
 * 一条**编解码能力**（`GET /iot/driver/capabilities`）。
 *
 * 与 {@link DriverDescriptor} 不是一回事：那份是「设备协议」（READ/WRITE/OBSERVE），
 * 这份是「报文编解码」（DECODE/ENCODE/HEALTH_CHECK）。两者同名不同源，合并会让
 * 「选了 Modbus 协议」与「选了 Modbus 编解码器」变成同一件事，而它们服务的入口不同
 * （现场连接 vs 上报接入）。
 */
export interface Capability {
  capabilityKey: string
  displayName: string
  vendor: string
  version: string
  transport: string
  operations: string[]
  configSchema: JsonSchema
  bindingSchema: JsonSchema
  defaultConfig?: Record<string, unknown> | null
  /** false = 轮询型能力（Modbus/S7），只在现场连接配置，不出现在此处下拉。 */
  pushIngestion?: boolean
  /** configSchema/bindingSchema 中 x-* 扩展的契约版本。 */
  schemaVersion?: string
}

/**
 * 表单 schema（JSON Schema 子集 + 本仓的 `x-*` 扩展）。
 *
 * 只声明**本仓会渲染**的那部分关键字：多声明的关键字会让读者以为页面支持它，
 * 而页面不认识的键一律不生效（静默）。
 */
export interface JsonSchema {
  type?: string
  title?: string
  description?: string
  required?: string[]
  enum?: unknown[]
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
  default?: unknown
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  minItems?: number
  maxItems?: number
  format?: string
  writeOnly?: boolean
  'x-schema-version'?: string
  'x-group'?: string
  'x-editor'?: string
  /** path-picker 取路径时相对样例的哪一层；缺省为整个样例根。 */
  'x-path-base'?: string
  /** 字段只在列出的映射模式下出现；缺省表示所有模式都显示。 */
  'x-mode'?: MappingMode[]
  /** Schema 根部声明该协议支持的映射模式；缺省为单属性。 */
  'x-mapping-modes'?: MappingMode[]
  'x-hidden'?: boolean
  'x-transports'?: string[]
  'x-sample'?: unknown
  'x-sample-config'?: Record<string, unknown>
  'x-sample-encoding'?: string
}
