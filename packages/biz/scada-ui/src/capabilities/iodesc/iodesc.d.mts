// 驱动描述模型（白皮书 §5.5.1）的公开契约。

export const LINK_TYPES: { SERIAL: 1; ETHERNET: 2; UNSPECIFIED: 0; SPECIAL_4: 4; SPECIAL_5: 5; SPECIAL_6: 6 }
export const PARITIES: { NONE: 0; ODD: 1; EVEN: 2 }
export const DATA_BITS: { BITS_1: 1; BITS_2: 2; BITS_3: 3 }
export const STOP_BITS: { ONE: 0; TWO: 2 }
export const VALUE_TYPES: { STRING: 0; INTEGER: 1; ENUM: 2; HEX: 3; BOOLEAN: 4; FLOAT: 5; FLOAT_PERCENT: 7; ENUM_MASK: 8; ENUM_BOOL: 9; NONE: -1 }
export const DATA_TYPES: { BOOL: 0; INT8: 1; INT16: 2; INT32: 3; INT64: 4; FLOAT: 5; STRING: 6; TIME: 7; ITEM: 8; DATETIME: 9 }

export interface CustomPar {
  name: string
  label: string
  type: number
  mode: number
  min: number
  max: number
  enumTable: string
  condition: string
  default: unknown
}

export interface LinkItem {
  id: number
  desc: string
  kind: number
  key: string
  dataType: number
  mode: number
  withType: boolean
  withBit: boolean
  withLowByte: boolean
  lowByte: boolean
  withMode: boolean
  min: number
  max: number
  enumTable: string
  fields: CustomPar[]
}

export interface IoDescItem {
  subtype: number
  label: string
  linkType: number | null
  init: { netPort: number; localPort: number; baud: number; parity: number; dataBit: number; stopBit: number; help: string; devAddr: unknown }
  devbase: {
    packLen: number
    packFormat: number
    withAddr: boolean
    addr: unknown
    broadcast: boolean
    writeFree: boolean
    ignoreTimeout: boolean
    multiChannel: boolean
    writeVariant: boolean
    dllTempl: string
    version: unknown
  }
  customPars: CustomPar[]
  linkItems: LinkItem[]
  enumTables: Record<string, { id: number; name: string }[]>
}

export interface IoDesc {
  subdir: string
  factory: string
  cat: string
  progname: string
  items: IoDescItem[]
}

export function defineIoDesc(input: { subdir: string; factory: string; cat?: string; progname?: string; items: Partial<IoDescItem>[] }): IoDesc
export function defineIoDescItem(input?: Partial<IoDescItem>): IoDescItem
export function defineCustomPar(input?: Partial<CustomPar>): CustomPar
export function defineLinkItem(input?: Partial<LinkItem>): LinkItem
export function normalizeEnumTables(input: Record<string, { id: number; name: string }[]>): Record<string, { id: number; name: string }[]>
export function toCnEnMap(desc: IoDesc): Record<string, string>
export function summarizeIoDesc(desc: IoDesc): {
  subdir: string
  factory: string
  cat: string
  itemCount: number
  labels: string[]
  linkTypes: number[]
  pointTypes: number
}
