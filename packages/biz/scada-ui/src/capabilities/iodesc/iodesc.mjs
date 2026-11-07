// 驱动描述模型（白皮书 §5.5.1）：按 `iodesc.xml`（137 套驱动实测）实现驱动描述 schema，
// 供驱动目录、设备建点与连接参数界面消费。纯函数内核，不做 XML 解析（解析器可后续接入），
// 只负责结构校验、归一化与序列化前的建模。
//
// 证据：/opt/realscada-target/refs/driver-framework-contract.md §3 与
// /opt/realscada-target/iodesc/*/iodesc.xml。

/** 链路类型（`LINKTYPE`）。取值分布实测：0、1(226)、2(60)、4/5/6(各 1~2)。 */
export const LINK_TYPES = {
  /** 串口（RS232/RS485）。 */
  SERIAL: 1,
  /** 以太网（TCP/UDP）。 */
  ETHERNET: 2,
  /** 未指定/特殊。 */
  UNSPECIFIED: 0,
  SPECIAL_4: 4,
  SPECIAL_5: 5,
  SPECIAL_6: 6
}

/** 校验位（`PARITY`）。 */
export const PARITIES = { NONE: 0, ODD: 1, EVEN: 2 }

/** 数据位（`DATABIT` 区间编码：1→5、2→6、3→7 位区间内的常见值）。 */
export const DATA_BITS = { BITS_1: 1, BITS_2: 2, BITS_3: 3 }

/** 停止位（`STOPBIT`：0→1 位、2→2 位）。 */
export const STOP_BITS = { ONE: 0, TWO: 2 }

/**
 * 点位/参数值类型（`TYPE`）。取值来自 137 套 iodesc 的聚合统计。
 */
export const VALUE_TYPES = {
  STRING: 0,
  INTEGER: 1,
  ENUM: 2,
  HEX: 3,
  BOOLEAN: 4,
  FLOAT: 5,
  FLOAT_PERCENT: 7,
  ENUM_MASK: 8,
  ENUM_BOOL: 9,
  NONE: -1
}

/** 遥测数据类型（`DATATYPE`）。 */
export const DATA_TYPES = {
  BOOL: 0,
  INT8: 1,
  INT16: 2,
  INT32: 3,
  INT64: 4,
  FLOAT: 5,
  STRING: 6,
  TIME: 7,
  ITEM: 8,
  DATETIME: 9
}

const LINK_TYPE_SET = new Set(Object.values(LINK_TYPES))
const VALUE_TYPE_SET = new Set(Object.values(VALUE_TYPES))
const DATA_TYPE_SET = new Set(Object.values(DATA_TYPES))

/**
 * 建模一个驱动描述（对应一份 iodesc.xml 的 `<root>`）。
 * @param input { subdir, factory, cat?, progname?, items }
 */
export function defineIoDesc(input) {
  const subdir = requireText(input?.subdir, '驱动缺少子目录（SUBDIR）')
  const factory = requireText(input?.factory, '驱动缺少厂商（FACTORY）')
  const items = (input?.items ?? []).map((item) => defineIoDescItem(item))
  if (items.length === 0) throw new Error('驱动至少需要一个设备型号（ITEM）')
  const subtypes = new Set(items.map((item) => item.subtype))
  if (subtypes.size !== items.length) throw new Error('同一驱动内的设备型号 SUBTYPE 必须唯一')
  return {
    subdir,
    factory,
    cat: input?.cat ?? '',
    progname: input?.progname ?? '',
    items
  }
}

/** 建模一个设备型号（`<ITEM>`）。 */
export function defineIoDescItem(input) {
  const item = input ?? {}
  const init = item.init ?? {}
  const devbase = item.devbase ?? {}
  return {
    subtype: integerOrThrow(item.subtype ?? 0, 'SUBTYPE'),
    label: String(item.label ?? ''),
    // 该型号可选的连接方式（不填则视为未指定）。
    linkType: optionalEnum(init.linkType, LINK_TYPE_SET, 'LINKTYPE'),
    init: {
      // 默认网络端口：ModBus=502、IEC104=102、SNMP=161、RealDb=20005。
      netPort: integerOr(init.netPort, 0, 'NETPORT'),
      localPort: integerOr(init.localPort, 0, 'LOCALPORT'),
      baud: integerOr(init.baud, 9600, 'BAUD'),
      parity: enumOr(init.parity, PARITIES.NONE, [0, 1, 2], 'PARITY'),
      dataBit: enumOr(init.dataBit, DATA_BITS.BITS_3, [1, 2, 3], 'DATABIT'),
      stopBit: enumOr(init.stopBit, STOP_BITS.ONE, [0, 2], 'STOPBIT'),
      help: String(init.help ?? ''),
      devAddr: init.devAddr ?? null
    },
    devbase: {
      packLen: positiveOr(devbase.packLen ?? 1024, 'PACKLEN'),
      packFormat: integerOr(devbase.packFormat, 1, 'PACKFORMAT'),
      withAddr: Boolean(devbase.withAddr),
      addr: devbase.addr ?? '',
      broadcast: Boolean(devbase.broadcast),
      writeFree: Boolean(devbase.writeFree),
      ignoreTimeout: Boolean(devbase.ignoreTimeout),
      multiChannel: Boolean(devbase.multiChannel),
      writeVariant: Boolean(devbase.writeVariant),
      // 打包模板 DLL：如 ModbusTempl。
      dllTempl: devbase.dllTempl ?? '',
      version: devbase.version ?? ''
    },
    customPars: (item.customPars ?? []).map((par) => defineCustomPar(par)),
    linkItems: (item.linkItems ?? []).map((point) => defineLinkItem(point)),
    enumTables: normalizeEnumTables(item.enumTables ?? {})
  }
}

/** 建模一个连接级自定义参数（`<CUSTOMPARS>` 项）。 */
export function defineCustomPar(input) {
  const par = input ?? {}
  return {
    name: requireText(par.name, '参数缺少名称'),
    label: String(par.label ?? ''),
    type: enumOr(par.type, VALUE_TYPES.STRING, VALUE_TYPE_SET, '参数 TYPE'),
    mode: enumOr(par.mode, 0, [0, 1, 2, 3], '参数 MODE'),
    min: numberOr(par.min, 0, '参数 MIN'),
    max: numberOr(par.max, 0, '参数 MAX'),
    enumTable: String(par.enumTable ?? ''),
    // 可见性/启用条件（原实现为 XML 片段，如 <HAVEUSERNAMEAUTH limit="1" op="0"/>）。
    condition: String(par.condition ?? ''),
    default: par.default ?? ''
  }
}

/**
 * 建模一个点位类型定义（`<LINKITEMSDEF>` 项）。
 * `key` 是该点类型的主键字段名（如 addr/INDEX/FUNCODE/instance）。
 */
export function defineLinkItem(input) {
  const point = input ?? {}
  const dataType = enumOr(point.dataType, DATA_TYPES.BOOL, DATA_TYPE_SET, 'DATATYPE')
  return {
    id: integerOrThrow(point.id ?? 0, '点位 ID'),
    desc: String(point.desc ?? ''),
    kind: integerOr(point.kind, 4, '点位 TYPE'),
    key: String(point.key ?? ''),
    dataType,
    mode: enumOr(point.mode, 0, [0, 1, 2], '点位 MODE'),
    withType: Boolean(point.withType),
    withBit: Boolean(point.withBit),
    withLowByte: Boolean(point.withLowByte),
    lowByte: Boolean(point.lowByte),
    withMode: Boolean(point.withMode),
    min: numberOr(point.min, 0, '点位 MIN'),
    max: numberOr(point.max, 100000, '点位 MAX'),
    enumTable: String(point.enumTable ?? ''),
    // 该点类型的字段清单（原实现为转义 XML；此处为字段定义数组）。
    fields: (point.fields ?? []).map((field) => defineCustomPar(field))
  }
}

/** 归一化命名枚举表：`{ NAME: [{ name, id }] }`。 */
export function normalizeEnumTables(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('枚举表必须是对象')
  const result = {}
  for (const [name, items] of Object.entries(input)) {
    if (!Array.isArray(items)) throw new Error(`枚举表 ${name} 必须是数组`)
    result[name] = items.map((entry) => ({ id: integerOrThrow(entry?.id ?? 0, `枚举 ${name} 的 ID`), name: String(entry?.name ?? '') }))
  }
  return result
}

/** 中英文键映射（`iodesc_cn_en.map`）：把显示名转为稳定键。 */
export function toCnEnMap(desc) {
  const map = {}
  for (const item of desc.items) {
    map[item.label] = item.label
    for (const point of item.linkItems) {
      map[point.desc] = point.key || point.desc
      for (const field of point.fields) map[field.label] = field.name
    }
    for (const par of item.customPars) map[par.label] = par.name
  }
  return map
}

/**
 * 驱动描述的展示摘要：用于驱动目录「按分类分组」呈现。
 */
export function summarizeIoDesc(desc) {
  return {
    subdir: desc.subdir,
    factory: desc.factory,
    cat: desc.cat,
    itemCount: desc.items.length,
    labels: desc.items.map((item) => item.label),
    linkTypes: [...new Set(desc.items.map((item) => item.linkType).filter((value) => value !== null))].sort((a, b) => a - b),
    pointTypes: desc.items.reduce((total, item) => total + item.linkItems.length, 0)
  }
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}

function numberOr(value, fallback, message) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${message} 必须是数值：${value}`)
  return number
}

function integerOr(value, fallback, message) {
  const number = numberOr(value, fallback, message)
  if (!Number.isInteger(number)) throw new Error(`${message} 必须是整数：${value}`)
  return number
}

function integerOrThrow(value, message) {
  const number = Number(value)
  if (!Number.isInteger(number)) throw new Error(`${message} 必须是整数：${value}`)
  return number
}

function positiveOr(value, message) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${message} 必须为正数：${value}`)
  return number
}

function enumOr(value, fallback, allowed, message) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  const set = allowed instanceof Set ? allowed : new Set(allowed)
  if (!set.has(number)) throw new Error(`未知 ${message}：${value}`)
  return number
}

function optionalEnum(value, allowed, message) {
  if (value === undefined || value === null || value === '') return null
  const number = Number(value)
  if (!allowed.has(number)) throw new Error(`未知 ${message}：${value}`)
  return number
}
