/**
 * `GET /iot/component/protocols` 的驱动目录。
 *
 * Kotlin 侧这份清单来自 `DeviceClientRegistry.defaults()` + PLC4X `discoverDrivers()`
 * 的运行时装配，是一份**静态能力声明**（不是数据库查询）：每个 `DeviceClient.protocols()`
 * 返回一个 `DeviceProtocol`，加上 `IndustrialDeviceClient` 从 PLC4X SDK 元数据生成的
 * `plc4x:*` descriptor，最后按 `(code, driverId)` 排序。
 *
 * TS 侧没有 PLC4X SDK，`plc4x-ts` 只有协议名没有 operations/示例，所以这里把 Kotlin
 * 的声明静态还原成一份等价清单。前端只用 code/name/driverId/operations/transports/
 * addressExample 渲染下拉与地址提示；options 按契约给出（连接配置页读的是另一端点，
 * 这里保留字段只为契约完整）。新增协议时同步 Kotlin 侧 `protocol-*` 的
 * `DeviceProtocol(...)` 声明。
 *
 * 界面下拉按 TS 已落地的驱动放行：`PLC4X_PROTOCOLS` 的 14 个 key 都有地址转换，
 * MQTT / OPC UA 分别由 `@zjarlin/mqtt-ts` / `@zjarlin/opcua-ts` 协议包接入
 * （见 `IMPLEMENTED_DRIVER_IDS`）。全量
 * `allDrivers()` 仍供写服务校验已保存装配，避免隐藏协议后旧数据无法保存。未接入的
 * Kotlin 协议继续留在全量清单里，等 TS 驱动落地后把 driverId 加入放行集合即可。
 *
 * ## 目录用**谁**的驱动声明（这条是拆包后新增的）
 *
 * 连接参数（`options`）由 `plc4x-ts` 的驱动声明生成，声明有两个来源：
 *
 * 1. **静态快照** `BUILTIN_DRIVERS`：HTTP 进程用它。plc 服务只装在 worker 进程里
 *    （`backend-ts/src/processes/worker.ts` 的 `PlcRuntime.open()`），HTTP 进程**没有** `ctx.plc`，
 *    所以 `/iot/component/protocols` 这类同步端点只能读静态快照；
 * 2. **运行期注册表** `plc.describeDrivers()`：worker 与任何真正装了 plc 服务的进程用它。
 *    运行期 `plc.register()` 的扩展驱动只有走这条才进得了目录 —— 早先目录写死
 *    `import { BUILTIN_DRIVERS }`，症状是「装了扩展驱动、界面上选不到」。
 *
 * 两条入口**共用一个实现**（`driversOf` / `visibleDriversOf`），差别只在传不传
 * descriptors。没有第二份拼装逻辑，所以不会出现「静态目录认得 rack、运行期目录不认」。
 */
import { BUILTIN_DRIVERS, describeDriverRegistry } from '@zjarlin/plc4x-ts'
import { IEC104_CONNECTION_PARAMETERS } from '@zjarlin/iec104-ts/shared'
import {
  CONNECTION_PARAMETERS,
  modbusSerialDataBitsOf,
  normalizeProtocolName,
  transportParametersOf,
} from '@zjarlin/plc4x-ts/shared'
import type { PlcDriverDescriptor } from '@zjarlin/plc4x-ts'
import type { PlcParameterSpec } from '@zjarlin/plc4x-ts/shared'
import type { DriverDescriptor, DriverOptionScope } from '../../shared/index.ts'
import { PLC4X_PROTOCOLS } from '../mapping/driver-mapping.ts'

type Descriptor = DriverDescriptor

function descriptor(
  code: string,
  name: string,
  driverId: string,
  operations: readonly string[],
  transports: readonly string[],
  defaultTransport: string,
  connectionExample?: string,
  addressExample?: string,
  extra: Partial<Descriptor> = {},
): Descriptor {
  // 手写的 `options`（MQTT / OPC UA 那两条）**也是协议上下文**：它们描述的是
  // 「这条协议怎么连」，不是传输层或通用项。默认补成 `protocol`，
  // 免得每条手写项都要重复写一遍同一个标签、还容易漏。
  const { options: handWritten, ...rest } = extra
  return {
    code, name, driverId,
    operations: [...operations],
    transports: [...transports],
    defaultTransport,
    // 两个示例列是**可选**（`DriverDescriptor.connectionExample?: string`），
    // 而 `exactOptionalPropertyTypes` 不认「显式给 undefined」等同于「不给」：
    // 直接写 `connectionExample` 会把 `string | undefined` 塞进 `string` 位。
    ...(connectionExample === undefined ? {} : { connectionExample }),
    ...(addressExample === undefined ? {} : { addressExample }),
    options: (handWritten ?? []).map((option) => ({ scope: "protocol" as const, ...option })),
    ...rest,
  }
}

const READ_OBSERVE = ['READ', 'OBSERVE']
const READ_WRITE_OBSERVE = ['READ', 'WRITE', 'OBSERVE']
// MQTT 的事件能力来自 `@zjarlin/mqtt-ts` 的主题报文订阅（`DeviceEventSource`），
// 与点位的 READ/WRITE/OBSERVE 独立；装配页按 `operations.includes('EVENTS')`
// 筛选可用连接，漏掉这一项会让新建事件绑定在界面上选不到这条连接。
const MQTT_OPERATIONS = ['READ', 'WRITE', 'OBSERVE', 'EVENTS']

/**
 * 内置驱动（对应 `DeviceClientRegistry.defaults()`，去掉已由 PLC4X 声明的 opcua 之外的重复）。
 * 顺序无关，返回前统一排序。
 */
/**
 * 表计四条目录项：**一个变体一条**。
 *
 * 645 / 188 在库里各注册了两个协议（`dlt645` 串口、`dlt645-over-tcp` 透传，
 * 188 同理），而族表里也各有两支。目录只放一条时级联器就只出一行，
 * 装了串口服务器的现场在界面上选不到那个变体 —— 这正是「只有一个 RS-485」的成因。
 *
 * 参数不在这里抄：`optionsOf()` 从库里那份驱动声明生成，串口变体自动带波特率、
 * TCP 变体自动不带。示例串按变体写全（`meter-address` 在声明里，写错会解析失败），
 * 声明查不到就给空参数而不是编一张表。
 */
const METER_ENTRIES: readonly {
  readonly code: string
  readonly name: string
  readonly operations: readonly string[]
  readonly connectionExample: string
  readonly addressExample: string
}[] = [
  {
    code: 'dlt645',
    name: 'DL/T 645-2007 电能表',
    operations: READ_WRITE_OBSERVE,
    connectionExample: 'dlt645:///dev/ttyUSB0?baud-rate=2400&meter-address=999999999999',
    addressExample: '02010100',
  },
  {
    code: 'dlt645-over-tcp',
    name: 'DL/T 645-2007 电能表 · TCP 透传',
    operations: READ_WRITE_OBSERVE,
    connectionExample: 'dlt645-over-tcp://127.0.0.1:37120?meter-address=999999999999',
    addressExample: '02010100',
  },
  {
    code: 'cjt188',
    name: 'CJ/T 188 水表 / 热量表',
    operations: READ_OBSERVE,
    connectionExample: 'cjt188:///dev/ttyUSB0?baud-rate=2400&meter-address=00000000000001&meter-type=16',
    addressExample: '901F',
  },
  {
    code: 'cjt188-over-tcp',
    name: 'CJ/T 188 水表 / 热量表 · TCP 透传',
    operations: READ_OBSERVE,
    connectionExample: 'cjt188-over-tcp://127.0.0.1:37121?meter-address=00000000000001&meter-type=16',
    addressExample: '901F',
  },
]

function meterEntries(): readonly Descriptor[] {
  // 声明取自静态快照（与 `BUILTIN_DESCRIPTORS` 同一来源），这里不新建第二份：
  // 传输能力（`transportKind`）也从声明读，目录才不会写成「选 RS-485、实际走 TCP」。
  const byProtocol = new Map(describeDriverRegistry(BUILTIN_DRIVERS).map((item) => [item.protocol, item]))
  return METER_ENTRIES.map((entry) => {
    const driver = byProtocol.get(entry.code)
    const transport = driver?.transportKind ?? (entry.code.endsWith('-over-tcp') ? 'tcp' : 'serial')
    return descriptor(
      entry.code,
      entry.name,
      entry.code,
      entry.operations,
      [transport],
      transport,
      entry.connectionExample,
      entry.addressExample,
      driver === undefined ? {} : { options: optionsOf(driver) },
    )
  })
}

const INSTALLED: readonly Descriptor[] = [
  descriptor('custom-tcp', '自定义 TCP 帧', 'custom-tcp', READ_OBSERVE, ['tcp'], 'tcp',
    'custom:tcp://127.0.0.1:38000?request=01&frame-mode=raw&byte-order=big-endian', '0:FLOAT32'),
  descriptor('custom-udp', '自定义 UDP 帧', 'custom-udp', READ_OBSERVE, ['udp'], 'udp',
    'custom:udp://127.0.0.1:38001?request=01&byte-order=big-endian', '0:FLOAT32'),
  descriptor('modbus-strict', 'Modbus TCP（严格帧校验 · 只读诊断）', 'modbus-strict', READ_OBSERVE, ['tcp'], 'tcp',
    'modbus-strict:tcp://127.0.0.1:502?unit-id=1&max-registers-per-request=12', 'input-register:101:INT'),
  descriptor('mtsics', 'Mettler-Toledo MT-SICS', 'mtsics', READ_OBSERVE, ['tcp'], 'tcp',
    'mtsics:tcp://127.0.0.1:1701', 'net'),
  descriptor('iec61850', 'IEC 61850 MMS', 'iec61850', READ_OBSERVE, ['tcp'], 'tcp',
    'iec61850:tcp://127.0.0.1:102', 'IED1/MMXU1.Vol.phsA:FLOAT32'),
  descriptor('gb28181', 'GB/T 28181 信令', 'gb28181', READ_OBSERVE, ['udp'], 'udp',
    'gb28181:udp://0.0.0.0:5060?server-id=34020000002000000001&password=pf-probe-2026', 'Query:DeviceStatus/Online'),
  descriptor('mewtocol', 'Panasonic MEWTOCOL-COM', 'mewtocol', READ_OBSERVE, ['tcp'], 'tcp',
    'mewtocol:tcp://127.0.0.1:2049?station=1', 'DT100:FLOAT32'),
  // 104 由 `@zjarlin/iec104-ts`（订阅栈）实现，不是 plc4x 驱动，所以只能手写目录项：
  // 它没有 `PlcDriverDescriptor`，参数表由那个包自己导出（`IEC104_CONNECTION_PARAMETERS`）。
  // `WRITE` 是**遥控**（选择-执行、设定值、时钟同步）—— 少了这一项，装配页的动作绑定
  // 按 `operations.includes('WRITE')` 筛连接，遥控就选不到这条连接。
  descriptor('iec-60870-5-104', 'IEC 60870-5-104 远动', 'iec-60870-5-104', READ_WRITE_OBSERVE,
    ['tcp'], 'tcp',
    'iec-60870-5-104:tcp://127.0.0.1:2404?common-address=1', '1/4001',
    {
      subscriptionBased: true,
      options: IEC104_CONNECTION_PARAMETERS.map((spec) => toOption(spec, 'protocol')),
    }),
  ...meterEntries(),
  descriptor('fins', 'Omron FINS', 'fins', READ_OBSERVE, ['tcp', 'udp'], 'tcp',
    'fins:tcp://127.0.0.1:9600', 'DM100:FLOAT32'),
  descriptor('bacnet', 'BACnet/IP', 'bacnet', READ_OBSERVE, ['udp'], 'udp',
    'bacnet:udp://127.0.0.1:47808?local-device-id=1234', 'analog-input:1/present-value'),
  descriptor('coap', 'CoAP JSON', 'coap', READ_OBSERVE, ['udp'], 'udp',
    'coap://127.0.0.1:5683', '/sensor/temperature#/value'),
  descriptor('http-json', 'HTTP JSON', 'http-json', READ_OBSERVE, ['http', 'https'], 'http',
    'http-json:http://127.0.0.1:8080', '/sensor#/temperature'),
  descriptor('mtconnect', 'MTConnect current', 'mtconnect', READ_OBSERVE, ['http', 'https'], 'http',
    'mtconnect:http://127.0.0.1:5000', '/current#demo-machine/position:DOUBLE'),
  descriptor('mqtt', 'MQTT', 'mqtt', MQTT_OPERATIONS, ['tcp', 'ssl'], 'tcp',
    'mqtt:tcp://127.0.0.1:1883?protocol-version=3.1.1&qos=1&max-age-ms=10000', 'device/state#/temperature',
    {
      subscriptionBased: true,
      // 与 Kotlin MessageDeviceClients 的 DeviceOption 逐项对应；连接页按这些字段渲染。
      // `enums` 是**页面渲染下拉**用的取值域；不写的话前端只能渲染自由文本框，
      // 而这两个字段的合法值都是有限的。取值必须与 `@zjarlin/mqtt-ts` 的会话实现一致
      // （`3.1.1` / `5.0` 是 mqtt.js 的 `protocolVersion` 字面量）。
      options: [
        { name: 'protocol-version', type: 'STRING', required: false, defaultValue: '3.1.1', secret: false, enums: ['3.1.1', '5.0'], description: 'MQTT 线协议版本；默认 3.1.1，可选 5.0' },
        { name: 'qos', type: 'INTEGER', required: false, defaultValue: '1', secret: false, enums: ['0', '1', '2'], description: '消息交付等级 0/1/2，发布确认不代表设备执行' },
        { name: 'max-age-ms', type: 'LONG', required: false, defaultValue: '10000', secret: false, description: '超过有效期没有新消息时标记 STALE' },
        { name: 'keep-alive', type: 'INTEGER', required: false, defaultValue: '10', secret: false, description: 'Broker 心跳秒数，与设备数据有效期独立' },
        { name: 'username', type: 'STRING', required: false, secret: false, description: 'Broker 用户名' },
        { name: 'password', type: 'STRING', required: false, secret: true, description: 'Broker 密码' },
      ],
    }),
  descriptor('opcua', 'OPC UA', 'opcua',
    // OBSERVE（Value 监控）/ EVENTS（EventNotifier）已由 opcua-ts 的会话订阅管理器接入。
    ['READ', 'WRITE', 'INVOKE', 'OBSERVE', 'EVENTS'], ['tcp'], 'tcp',
    'opc.tcp://127.0.0.1:4840', 'ns=2;s=Temperature',
    {
      // 连接页按这份清单渲染；凭证模型已从 Kotlin Milo 的 JKS 换成 node-opcua 的 PEM。
      // JKS 专用的 client-key-password / client-key-alias / client-keystore-type 已移除；
      // client-keystore-password 也移除：协议层把 PEM 私钥原样写入 PKI 目录，不支持加密私钥口令。
      // # 需写成 %23（连接串按 URL 解析），与 Kotlin 口径一致。
      options: [
        // `enums` 的取值就是 `@zjarlin/opcua-ts` 认的字面量（`None` / `Basic256Sha256` …），
        // 与 Kotlin Milo 的 `SecurityPolicy` 同名。页面按这份清单渲染下拉，
        // 不再自己抄一张 `opcuaChoices` 表。
        { name: 'security-policy', type: 'STRING', required: false, defaultValue: 'None', secret: false, enums: ['None', 'Basic128Rsa15', 'Basic256', 'Basic256Sha256', 'Aes128_Sha256_RsaOaep', 'Aes256_Sha256_RsaPss'], description: 'None / Basic128Rsa15 / Basic256 / Basic256Sha256 / Aes128_Sha256_RsaOaep / Aes256_Sha256_RsaPss；服务器不提供该端点时直接报错，不自动降级' },
        { name: 'security-mode', type: 'STRING', required: false, defaultValue: 'None', secret: false, enums: ['None', 'Sign', 'SignAndEncrypt'], description: 'None / Sign / SignAndEncrypt；策略非 None 时必须选 Sign 或 SignAndEncrypt' },
        { name: 'username', type: 'STRING', required: false, secret: false, description: '可选的用户名身份' },
        { name: 'password', type: 'STRING', required: false, secret: true, description: '用户名身份的密码' },
        { name: 'client-keystore', type: 'STRING', required: false, secret: false, description: '客户端 PEM 证书（含 CERTIFICATE + 未加密的 PRIVATE KEY）；推荐界面上传后的 cert://引用，未配置时 node-opcua 自动生成证书' },
        { name: 'trust-certificates', type: 'STRING', required: false, secret: false, description: '服务端证书/CA 的 PEM（可含多张）；推荐界面上传后的 cert://引用，配置后严格校验服务端证书；与 trust-all 二选一' },
        { name: 'trust-all', type: 'BOOLEAN', required: false, defaultValue: 'false', secret: false, description: '跳过服务端证书校验，仅限隔离测试环境；生产必须配置 trust-certificates' },
      ],
    }),
]

/**
 * PLC4X 驱动（对应 `IndustrialDeviceClient.protocols()` → `PlcDriver.descriptor()`）。
 * 清单来自 `ProtocolCatalog.protocolExamples`；握手打不通的 `ab-eth`/`eip` 只保留示例
 * 不声明读写，`iec-60870-5-104` 只订阅。这里只列有示例的驱动——与 Kotlin 一致，
 * PLC4X 会为**所有**已安装协议码生成 descriptor，但组件库向导关心的是能填地址的那些。
 */
const PLC4X_EXAMPLES: Readonly<Record<string, readonly [string, string]>> = {
  'modbus-tcp': ['modbus-tcp://127.0.0.1:502?unit-id=1', 'holding-register:1:INT'],
  'modbus-udp': ['modbus-udp://127.0.0.1:502?unit-id=1', 'holding-register:1:INT'],
  'modbus-rtu': ['modbus-rtu:///dev/ttyUSB0?baud-rate=9600&unit-id=1', 'holding-register:1:INT'],
  'modbus-rtu-over-tcp': ['modbus-rtu-over-tcp://127.0.0.1:502?unit-id=1', 'holding-register:1:INT'],
  'modbus-ascii': ['modbus-ascii:///dev/ttyUSB0?baud-rate=9600&unit-id=1', 'holding-register:1:INT'],
  'modbus-ascii-over-tcp': ['modbus-ascii-over-tcp://127.0.0.1:502?unit-id=1', 'holding-register:1:INT'],
  // S7 只有一个目录项；机型由连接参数 `model` 选择（缺省 S200Smart）。
  'siemens-s7-200smart': [
    'siemens-s7-200smart://127.0.0.1:102?rack=0&slot=1&model=S200Smart',
    '%DB1.DBW0:INT',
  ],
  'melsec-mc-tcp': ['melsec-mc-tcp://127.0.0.1:6000', 'D100:INT'],
  'melsec-mc-udp': ['melsec-mc-udp://127.0.0.1:6000', 'D100:INT'],
  'melsec-mc-ascii-tcp': ['melsec-mc-ascii-tcp://127.0.0.1:6000', 'D100:INT'],
  'melsec-mc-ascii-udp': ['melsec-mc-ascii-udp://127.0.0.1:6000', 'D100:INT'],
  'omron-fins-tcp': ['omron-fins-tcp://127.0.0.1:9600?station=1', 'DM100:FLOAT32'],
  'omron-fins-udp': ['omron-fins-udp://127.0.0.1:9600?station=1', 'DM100:FLOAT32'],
  'ge-srtp': ['ge-srtp://127.0.0.1:18245', 'R1:INT'],
  slmp: ['slmp:tcp://127.0.0.1:5000', 'D0:INT'],
  'ab-eth': ['ab-eth://127.0.0.1:44818', 'N7:0:WORD'],
  eip: ['eip://127.0.0.1:44818', 'Tag1'],
  logix: ['logix://127.0.0.1:44818?force-unconnected-operation=true', 'Tag1'],
}

const UNREADABLE = new Set(['ab-eth', 'eip'])



/**
 * plc4x-ts 驱动声明的连接参数 → 界面选项。
 *
 * 为什么从驱动声明生成而不是在页面上手写一张表：参数的名字、类型、范围、默认值
 * 都只在库里写一份（`driver.connectionParameters`）。页面再抄一张，就会出现
 * 「界面能填 `rack`、库不认」或「库换了默认值、界面还显示老默认」。
 *
 * `transport` 由声明所在的那一组决定：协议自带的参数不带 `transport`（任何传输都要），
 * 串口参数只对 `serial` 显示 —— 页面据此隐藏无关项，不需要再判协议名。
 */
function optionsOf(driver: PlcDriverDescriptor): DriverDescriptor['options'] {
  const protocol = (driver.connectionParameters ?? []).map((spec) => toOption(spec, "protocol"))
  const transportSpecs = transportParametersOf(driver.transportKind)
  // 协议声明「这一项对我恒定、改不动」的通用参数不进表单：S7 的地址恒零基、线上恒大端，
  // 露出下拉只会让人以为能改，改完不生效还没有任何报错。
  // 排除清单来自驱动（`driver.connectionParameterExclusions`），页面不持有第二张按协议名的表。
  const excluded = new Set(driver.connectionParameterExclusions)
  const shared = CONNECTION_PARAMETERS.filter((spec) => !excluded.has(spec.name)).map((spec) =>
    // `byte-order` 在库声明里没有 `default`：真正的缺省值随驱动而变
    // （Modbus 是 CDAB、S7 是 ABCD、GE 是 DCBA）。表单留空时生效的就是驱动默认值，
    // 所以把**这条驱动的**默认值当成占位提示下发 —— 否则空下拉 +「请选择」会让人
    // 以为必须选一次，而实际留空已经在用 CDAB 解析。
    spec.name === "byte-order" && spec.default === undefined
      ? toOption({ ...spec, default: driver.defaultDataFormat }, "common")
      : toOption(spec, "common"),
  )
  // Modbus 串行帧对数据位有额外限制（RTU 定长 8 位、ASCII 允许 7 位）。这条是**帧格式**
  // 知识，由库的 `modbusSerialDataBitsOf()` 回答；在这里收窄枚举，页面就完全不需要
  // 认识「Modbus 只能用哪几档」—— 页面只渲染契约给出的 `enums`。
  const serialDataBits = modbusSerialDataBitsOf(driver.protocol)
  const serialOnly = driver.transportKind === "serial"
    ? transportSpecs.map((spec) => ({
        ...toOption(
          serialDataBits !== undefined && spec.name === "data-bits" && spec.values !== undefined
            ? { ...spec, values: spec.values.filter((value) => serialDataBits.includes(value)) }
            : spec,
          "transport",
        ),
        transport: "serial",
      }))
    : []
  return [
    ...protocol,
    ...shared,
    ...(driver.transportKind === "serial"
      ? serialOnly
      : transportSpecs.map((spec) => toOption(spec, "transport"))),
  ]
}

/**
 * 库声明 → 页面渲染说明。
 *
 * `min` / `max` / `values` **必须**搬过来：不搬的话页面只能自己猜区间
 * （`ConnectionOptions.vue` 早先把 `unit-id` 的 0..255 写死在模板里），
 * 而库把 `pdu-size` 定成 64..4096 —— 两边一旦不一致，症状是「界面填得进去、
 * 保存后 worker 报 CONNECT_FAILED」，用户看不到任何红字。
 *
 * `title` 也搬：它是库给的中文名（`请求 PDU 长度`），页面优先用它，缺省才回落到
 * i18n 词条或键名。三处各写一份标题迟早会漂，而「哪个才是真的」没有判据。
 */
function toOption(
  spec: PlcParameterSpec,
  scope: DriverOptionScope,
): DriverDescriptor['options'][number] {
  return {
    name: spec.name,
    title: spec.title,
    type: optionTypeOf(spec),
    required: spec.required === true,
    // 十六进制默认值同样要带 `0x`：`spec.default` 是**数值**（`0xff` 存成 255），
    // 写成 `String(255)` 后页面按 hex 读回 597 —— 占位提示与生效值又差一个进制。
    ...(spec.default === undefined
      ? {}
      : {
          defaultValue:
            spec.kind === "hex" && typeof spec.default === "number"
              ? `0x${spec.default.toString(16)}`
              : String(spec.default),
        }),
    ...(spec.description === undefined ? {} : { description: spec.description }),
    secret: spec.secret === true,
    ...(spec.min === undefined ? {} : { min: spec.min }),
    ...(spec.max === undefined ? {} : { max: spec.max }),
    ...(spec.values === undefined ? {} : { enums: [...spec.values] }),
    scope,
    // 十六进制必须原样搬过来：库按 `parseInt(text, 16)` 解析，页面若按十进制显示，
    // 界面上写着 255、实际发出 597 —— 差一个进制，且没有任何报错。
    ...(spec.kind === "hex" ? { base: 16 as const } : {}),
    // 接线参数（波特率 / 数据位 / 停止位 / 校验位）与链路上的行为（超时 / 重连）分开：
    // 界面把前者和设备名放在同一格，后者留在「传输参数」。
    ...(spec.link === true ? { link: true } : {}),
  }
}

function optionTypeOf(spec: PlcParameterSpec): string {
  if (spec.kind === "bool") return "BOOLEAN"
  if (spec.kind === "int" || spec.kind === "hex") return "INTEGER"
  return "STRING"
}

/**
 * PLC4X 段：把 `PLC4X_EXAMPLES` 逐条变成 descriptor，连接参数从**传入的**驱动声明读。
 *
 * 查不到声明的（Kotlin 遗留、TS 未实现）不给 `options` —— 页面据此不渲染表单，
 * 而不是渲染一张「填了也不生效」的表。
 */
function industrialOf(descriptors: readonly PlcDriverDescriptor[]): readonly Descriptor[] {
  const byProtocol = new Map(descriptors.map((item) => [item.protocol, item]))
  return Object.entries(PLC4X_EXAMPLES).map(
    ([code, [connectionExample, addressExample]]) => {
      const operations = UNREADABLE.has(code) ? [] : READ_WRITE_OBSERVE
      // 只有原生串口变体走 serial；`*-over-tcp`、三菱 ASCII（仍是 TCP/UDP）不能被误判。
      const transport = code === 'modbus-rtu' || code === 'modbus-ascii'
        ? 'serial'
        : code.endsWith('-udp') ? 'udp' : 'tcp'
      // 驱动声明是参数的唯一来源。目录 code 与协议名现在是同一个（S7 别名表已退役）。
      const driver = byProtocol.get(code)
      return descriptor(
        code,
        code,
        `plc4x:${code}`,
        operations,
        [transport],
        transport,
        connectionExample,
        addressExample,
        {
          ...(driver === undefined ? {} : { options: optionsOf(driver) }),
        },
      )
    },
  )
}

/**
 * 运行期源码驱动 → 目录项。
 *
 * 唯一来源是 `iot_driver_source` 的声明快照（worker 侧则来自同一行的源码装载结果）：
 * 页面不持有第二张自定义协议表，内置协议也不会被源码覆盖（保存时已拒绝同名）。
 * 连接示例由驱动声明的默认端口与传输拼出，不是作者手填的；地址示例留空，
 * 因为自定义地址语法只有驱动作者知道，凭空编一条示例会把运维带错方向。
 */
function runtimeOf(descriptors: readonly PlcDriverDescriptor[], protocols: readonly string[]): readonly Descriptor[] {
  const byProtocol = new Map(descriptors.map((item) => [item.protocol, item]))
  return [...new Set(protocols)].sort().map((code) => {
    const driver = byProtocol.get(code)
    if (driver === undefined) return undefined
    const transport = driver.transportKind
    const host = transport === 'serial' ? '/dev/ttyUSB0' : '127.0.0.1'
    const port = driver.defaultPort
    const connectionExample = transport === 'serial'
      ? `${code}:serial://${host}`
      : `${code}:${transport}://${host}${port === undefined ? '' : `:${port}`}`
    return descriptor(
      code,
      code,
      `plc4x:${code}`,
      driver.capabilities.read || driver.capabilities.write ? READ_WRITE_OBSERVE : READ_OBSERVE,
      [transport],
      transport,
      connectionExample,
      undefined,
      {
        subscriptionBased: false,
        options: optionsOf(driver),
      },
    )
  }).filter((item): item is Descriptor => item !== undefined)
}

/** 与 Kotlin `InstalledDeviceClient.protocols()` 同口径：按 (code, driverId) 排序。 */
function sortedDrivers(descriptors: readonly PlcDriverDescriptor[]): readonly DriverDescriptor[] {
  return [...INSTALLED, ...industrialOf(descriptors)].sort(
    (a, b) => a.code.localeCompare(b.code) || a.driverId.localeCompare(b.driverId),
  )
}

/**
 * 静态快照：`BUILTIN_DRIVERS` 派生的声明表。
 *
 * 不手抄：`describeDriverRegistry()` 是 `plc.describeDrivers()` 的同一份映射
 * （同协议取栈顶、按协议名排序），所以两处口径不可能漂。
 */
const BUILTIN_DESCRIPTORS: readonly PlcDriverDescriptor[] = describeDriverRegistry(BUILTIN_DRIVERS)

/** 静态内置声明（HTTP 进程在没有 worker 注册表时的那一份）。 */
export function builtinDriverDescriptors(): readonly PlcDriverDescriptor[] {
  return BUILTIN_DESCRIPTORS
}

/**
 * 内置声明与已启用运行期声明合并。
 *
 * 同名协议**运行期在前**：保存接口已拒绝覆盖内置协议，这里以后者覆盖前者只是
 * 把「不可能同时存在」变成确定结果，免得依赖数组顺序。目录渲染随后会按协议去重。
 */
export function driverDescriptorsWithRuntime(
  runtime: readonly PlcDriverDescriptor[],
): readonly PlcDriverDescriptor[] {
  const byProtocol = new Map<string, PlcDriverDescriptor>()
  for (const item of BUILTIN_DESCRIPTORS) byProtocol.set(item.protocol, item)
  for (const item of runtime) byProtocol.set(item.protocol, item)
  return [...byProtocol.values()].sort((a, b) => a.protocol.localeCompare(b.protocol))
}

/**
 * 全量目录（含 Kotlin 遗留协议）。
 *
 * 传 `descriptors` = 用运行期注册表（worker / 任何装了 plc 服务的进程）；
 * 不传 = 用静态快照（HTTP 进程，见文件头「目录用谁的驱动声明」）。
 *
 * 写服务校验已保存装配用**全量**：隐藏协议后旧数据仍要能保存。
 */
export function driversOf(
  descriptors: readonly PlcDriverDescriptor[] = BUILTIN_DESCRIPTORS,
): readonly DriverDescriptor[] {
  return sortedDrivers(descriptors)
}

/**
 * 全量目录（含运行期源码驱动）。
 *
 * `runtimeProtocols` 由持久化行给出；声明来自同一批行的 `descriptor` 快照。
 * 与内置目录共用 `sortedDrivers()`，排序不会因为「自定义协议是后加的」而排到末尾。
 */
export function driversWithRuntime(
  descriptors: readonly PlcDriverDescriptor[],
  runtimeProtocols: readonly string[],
): readonly DriverDescriptor[] {
  return [...sortedDrivers(descriptors), ...runtimeOf(descriptors, runtimeProtocols)].sort(
    (a, b) => a.code.localeCompare(b.code) || a.driverId.localeCompare(b.driverId),
  )
}

/** 兼容入口 = 静态快照的全量目录。新代码优先用 `driversOf(descriptors)`。 */
export function allDrivers(): readonly DriverDescriptor[] {
  return driversOf()
}

/**
 * 界面下拉按**已注册**驱动放行；服务端校验已保存装配仍用全量 `driversOf()`。
 *
 * 判据用「注册表里有没有这个协议」而不是写死一张 id 表：运行期 `plc.register()`
 * 的扩展驱动只要注册过就出现在下拉里。S7 只剩 `siemens-s7-200smart` 一个协议；
 * 存量里的 `plc4x:s7` / `plc4x:siemens-s7` 由 `normalizeProtocolName()` 归一到它。
 */
export function visibleDriversOf(
  descriptors: readonly PlcDriverDescriptor[] = BUILTIN_DESCRIPTORS,
): readonly DriverDescriptor[] {
  const usable = usableDriverOf(descriptors)
  return driversOf(descriptors).filter((driver) => usable(driver.driverId))
}

/**
 * 「目录项是否真的可用」只有这一份判据。
 *
 * 早先 `visibleDriversOf()` 有一条手写的 `plc4x:s7 → plc4x:siemens-s7` 特判，
 * `visibleDriversWithRuntime()` 没有；于是 S7 目录项在级联器里被静默丢掉、
 * 运行时列表又原样显示两条。归一放到 `normalizeProtocolName()`，两条入口共用它，
 * 不能再各写一套。
 */
function usableDriverOf(
  descriptors: readonly PlcDriverDescriptor[],
): (driverId: string) => boolean {
  const registered = new Set(descriptors.map((item) => normalizeProtocolName(item.protocol)))
  // MQTT / OPC UA 不在 plc4x 注册表里：它们由 `@zjarlin/mqtt-ts` / `@zjarlin/opcua-ts`
  // 两个独立协议包接入（订阅型，不塞进 plc4x-ts 的一问一答会话），所以按包存在放行。
  // 不在 plc4x 注册表里的三条订阅栈协议：MQTT / OPC UA / IEC 60870-5-104 分别由
  // `@zjarlin/mqtt-ts` / `@zjarlin/opcua-ts` / `@zjarlin/iec104-ts` 三个独立包接入
  // （订阅型，不塞进 plc4x-ts 的一问一答会话），所以按包存在放行。漏放行一条的症状是
  // 「`allDrivers()` 里有、协议下拉里没有」，不报错、也不显示。
  const external = new Set(['mqtt', 'opcua', 'iec-60870-5-104', 'iec104'])
  return (driverId: string): boolean => {
    const protocol = normalizeProtocolName(driverId)
    return external.has(protocol) || registered.has(protocol)
  }
}

/**
 * 带运行期源码驱动的界面下拉。
 *
 * `descriptors` 传**已注册**的驱动声明（内置 + 已装载源码），`runtimeProtocols` 传
 * 持久化行里启用且声明可读的协议名。目录项合并后仍按 `driverId` 判可用 —— 一条
 * 只在库里存在、worker 没有装载的源码驱动不会出现在下拉里，否则用户能选到一个
 * 采不到数的协议。
 */
export function visibleDriversWithRuntime(
  descriptors: readonly PlcDriverDescriptor[],
  runtimeProtocols: readonly string[],
): readonly DriverDescriptor[] {
  const usable = usableDriverOf(descriptors)
  return driversWithRuntime(descriptors, runtimeProtocols).filter((driver) =>
    usable(driver.driverId))
}

/** 兼容入口 = 静态快照的可见目录。 */
export function visibleDrivers(): readonly DriverDescriptor[] {
  return visibleDriversOf()
}

/**
 * 一条连接能否接结构化事件：只看目录声明里有没有 `EVENTS`。
 *
 * 装配保存必须用这个判据，不能自己列 driverId：
 * - OPC UA / MQTT 在 `INSTALLED` 里声明 `EVENTS`；
 * - plc4x 家族没有结构化事件通道，目录里也就没有这一项；
 * - 运行期源码驱动由 `driversWithRuntime()` 追加，当前不声明事件能力。
 *
 * 查不到目录项时按**不支持**处理：保存期已经能确定这条连接的驱动不存在或未装载，
 * 放行只会让 worker 在启动后才发现事件绑定永远跑不起来。条件事件不走这条判据。
 */
export function connectionSupportsEvents(
  connection: { readonly driverId?: string | null; readonly protocolCode?: string | null },
  descriptors: readonly PlcDriverDescriptor[] = BUILTIN_DESCRIPTORS,
): boolean {
  const driverId = String(connection.driverId ?? '').trim()
  const protocolCode = String(connection.protocolCode ?? '').trim()
  const driver = driversOf(descriptors).find((item) =>
    (driverId !== '' && item.driverId === driverId)
    || (protocolCode !== '' && item.code === protocolCode))
  return driver?.operations.includes('EVENTS') === true
}

/**
 * 有地址转换的协议（`PLC4X_PROTOCOLS`）与驱动声明的一致性守卫。
 *
 * 两处清单漂移的症状是「下拉里有这个协议、配了地址却转换不了」——没有任何报错，
 * 只是采集一直是 `bad`。返回 `{ missing, extra }` 供用例断言两者为空。
 */
export function protocolDriftOf(
  descriptors: readonly PlcDriverDescriptor[] = BUILTIN_DESCRIPTORS,
): { readonly missing: string[]; readonly extra: string[] } {
  const declared = new Set(descriptors.map((item) => item.protocol))
  const converted = new Set<string>(PLC4X_PROTOCOLS)
  const missing = [...converted].filter((protocol) => !declared.has(protocol)).sort()
  const extra = [...declared].filter((protocol) => !converted.has(protocol)).sort()
  return { missing, extra }
}
