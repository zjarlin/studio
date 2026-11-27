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
 * 这里保留字段只为契约完整）。新增协议时同步 `studio/lib/biz/iot/protocol-*` 的
 * `DeviceProtocol(...)` 声明。
 *
 * 界面下拉按 TS 已落地的驱动放行：`PLC4X_PROTOCOLS` 的 15 个 key 都有地址转换，
 * MQTT / OPC UA 分别由 `@zjarlin/mqtt-ts` / `@zjarlin/opcua-ts` 协议包接入
 * （见 `IMPLEMENTED_DRIVER_IDS`）。全量
 * `allDrivers()` 仍供写服务校验已保存装配，避免隐藏协议后旧数据无法保存。未接入的
 * Kotlin 协议继续留在全量清单里，等 TS 驱动落地后把 driverId 加入放行集合即可。
 */
import type { DriverDescriptor } from '../shared/index.ts'
import { PLC4X_PROTOCOLS } from './runtime/driver-mapping.ts'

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
    options: [],
    ...extra,
  }
}

const READ_OBSERVE = ['READ', 'OBSERVE']
const READ_WRITE_OBSERVE = ['READ', 'WRITE', 'OBSERVE']

/**
 * 内置驱动（对应 `DeviceClientRegistry.defaults()`，去掉已由 PLC4X 声明的 opcua 之外的重复）。
 * 顺序无关，返回前统一排序。
 */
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
  descriptor('cjt188', 'CJ/T 188-2004', 'cjt188', READ_OBSERVE, ['tcp'], 'tcp',
    'cjt188:tcp://127.0.0.1:37121?meter-address=00000000000001&meter-type=16', '901F/total-volume'),
  descriptor('dlt645', 'DL/T 645-2007', 'dlt645', READ_OBSERVE, ['tcp'], 'tcp',
    'dlt645:tcp://127.0.0.1:37120?meter-address=000000000001', '02010100'),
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
  descriptor('mqtt', 'MQTT', 'mqtt', READ_WRITE_OBSERVE, ['tcp', 'ssl'], 'tcp',
    'mqtt:tcp://127.0.0.1:1883?protocol-version=3.1.1&qos=1&max-age-ms=10000', 'device/state#/temperature',
    {
      subscriptionBased: true,
      // 与 Kotlin MessageDeviceClients 的 DeviceOption 逐项对应；连接页按这些字段渲染。
      options: [
        { name: 'protocol-version', type: 'STRING', required: false, defaultValue: '3.1.1', secret: false, description: 'MQTT 线协议版本；默认 3.1.1，可选 5.0' },
        { name: 'qos', type: 'INTEGER', required: false, defaultValue: '1', secret: false, description: '消息交付等级 0/1/2，发布确认不代表设备执行' },
        { name: 'max-age-ms', type: 'LONG', required: false, defaultValue: '10000', secret: false, description: '超过有效期没有新消息时标记 STALE' },
        { name: 'keep-alive', type: 'INTEGER', required: false, defaultValue: '10', secret: false, description: 'Broker 心跳秒数，与设备数据有效期独立' },
        { name: 'username', type: 'STRING', required: false, secret: false, description: 'Broker 用户名' },
        { name: 'password', type: 'STRING', required: false, secret: true, description: 'Broker 密码' },
      ],
    }),
  descriptor('opcua', 'OPC UA', 'opcua',
    // 阶段 2 放开 INVOKE（OPC UA Call Service 已实现）；OBSERVE/EVENTS 待后续阶段。
    ['READ', 'WRITE', 'INVOKE'], ['tcp'], 'tcp',
    'opc.tcp://127.0.0.1:4840', 'ns=2;s=Temperature',
    {
      // 连接页按这份清单渲染；凭证模型已从 Kotlin Milo 的 JKS 换成 node-opcua 的 PEM。
      // JKS 专用的 client-key-password / client-key-alias / client-keystore-type 已移除；
      // client-keystore-password 也移除：协议层把 PEM 私钥原样写入 PKI 目录，不支持加密私钥口令。
      // # 需写成 %23（连接串按 URL 解析），与 Kotlin 口径一致。
      options: [
        { name: 'security-policy', type: 'STRING', required: false, defaultValue: 'None', secret: false, description: 'None / Basic128Rsa15 / Basic256 / Basic256Sha256 / Aes128_Sha256_RsaOaep / Aes256_Sha256_RsaPss；服务器不提供该端点时直接报错，不自动降级' },
        { name: 'security-mode', type: 'STRING', required: false, defaultValue: 'None', secret: false, description: 'None / Sign / SignAndEncrypt；策略非 None 时必须选 Sign 或 SignAndEncrypt' },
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
  'modbus-tcp': ['modbus-tcp:tcp://127.0.0.1:502?default-unit-identifier=1', 'holding-register:1:INT'],
  'modbus-udp': ['modbus-udp:udp://127.0.0.1:502?default-unit-identifier=1', 'holding-register:1:INT'],
  'modbus-rtu': ['modbus-rtu:serial:///dev/ttyUSB0?default-unit-identifier=1', 'holding-register:1:INT'],
  'modbus-rtu-over-tcp': ['modbus-rtu-over-tcp:tcp://127.0.0.1:502?default-unit-identifier=1', 'holding-register:1:INT'],
  'modbus-ascii': ['modbus-ascii:serial:///dev/ttyUSB0?default-unit-identifier=1', 'holding-register:1:INT'],
  'modbus-ascii-over-tcp': ['modbus-ascii-over-tcp:tcp://127.0.0.1:502?default-unit-identifier=1', 'holding-register:1:INT'],
  s7: ['s7:cotp://127.0.0.1:102?cotp.remote-rack=0&cotp.remote-slot=1', '%DB1.DBW0:INT'],
  'siemens-s7-200smart': ['siemens-s7-200smart:tcp://127.0.0.1:102', '%DB1.DBW0:INT'],
  'melsec-mc-tcp': ['melsec-mc-tcp:tcp://127.0.0.1:6000', 'D100:INT'],
  'melsec-mc-udp': ['melsec-mc-udp:udp://127.0.0.1:6000', 'D100:INT'],
  'melsec-mc-ascii-tcp': ['melsec-mc-ascii-tcp:tcp://127.0.0.1:6000', 'D100:INT'],
  'melsec-mc-ascii-udp': ['melsec-mc-ascii-udp:udp://127.0.0.1:6000', 'D100:INT'],
  'omron-fins-tcp': ['omron-fins-tcp:tcp://127.0.0.1:9600?station=1', 'DM100:FLOAT32'],
  'omron-fins-udp': ['omron-fins-udp:udp://127.0.0.1:9600?station=1', 'DM100:FLOAT32'],
  'ge-srtp': ['ge-srtp:tcp://127.0.0.1:18245', 'R1:INT'],
  opcua: ['opcua:tcp://127.0.0.1:4840', 'ns=2;s=Temperature'],
  'iec-60870-5-104': ['iec-60870-5-104:tcp://127.0.0.1:2404', '1/4001'],
  slmp: ['slmp:tcp://127.0.0.1:5000', 'D0:INT'],
  'ab-eth': ['ab-eth://127.0.0.1:44818', 'N7:0:WORD'],
  eip: ['eip://127.0.0.1:44818', 'Tag1'],
  logix: ['logix://127.0.0.1:44818?force-unconnected-operation=true', 'Tag1'],
}

const UNREADABLE = new Set(['ab-eth', 'eip'])

const INDUSTRIAL: readonly Descriptor[] = Object.entries(PLC4X_EXAMPLES).map(
  ([code, [connectionExample, addressExample]]) => {
    const subscription = code === 'iec-60870-5-104'
    const operations = subscription
      ? ['OBSERVE']
      : UNREADABLE.has(code) ? [] : READ_WRITE_OBSERVE
    // 只有原生串口变体走 serial；`*-over-tcp`、三菱 ASCII（仍是 TCP/UDP）不能被误判。
    const transport = code === 'modbus-rtu' || code === 'modbus-ascii'
      ? 'serial'
      : code.endsWith('-udp') ? 'udp' : 'tcp'
    return descriptor(
      code,
      code,
      `plc4x:${code}`,
      operations,
      [transport],
      transport,
      connectionExample,
      addressExample,
      subscription ? { subscriptionBased: true } : {},
    )
  },
)

/** 与 Kotlin `InstalledDeviceClient.protocols()` 同口径：按 (code, driverId) 排序。 */
export function allDrivers(): readonly DriverDescriptor[] {
  return [...INSTALLED, ...INDUSTRIAL].sort(
    (a, b) => a.code.localeCompare(b.code) || a.driverId.localeCompare(b.driverId),
  )
}

/** 已落地 TS 驱动的目录 id；Kotlin 遗留协议没有对应实现，不进界面下拉。 */
const IMPLEMENTED_DRIVER_IDS = new Set([
  ...PLC4X_PROTOCOLS.map((key) => `plc4x:${key}`),
  // Kotlin 平台目录沿用 `s7` 别名；它对应的就是 plc4x-ts 的 siemens-s7。
  'plc4x:s7',
  // MQTT 走 @zjarlin/mqtt-ts 独立协议包（订阅型，不塞进 plc4x-ts 的一问一答会话）。
  'mqtt',
  // OPC UA 走 @zjarlin/opcua-ts 独立协议包（阶段 1：READ/WRITE）。
  'opcua',
])

/** 界面下拉按驱动库实现放行；服务端校验已保存装配仍用全量 `allDrivers()`。 */
export function visibleDrivers(): readonly DriverDescriptor[] {
  return allDrivers().filter((driver) => IMPLEMENTED_DRIVER_IDS.has(driver.driverId))
}
