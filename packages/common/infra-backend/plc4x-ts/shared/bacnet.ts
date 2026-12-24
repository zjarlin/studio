import { invalidAddress } from "./address.ts"

export interface BacnetObjectTypeSpec {
  readonly id: number
  readonly name: string
  readonly aliases: readonly string[]
  readonly analog: boolean
  readonly binary: boolean
  readonly writable: boolean
}

/** BACnet/IP 常用对象类型；名字与映射只在这里维护一份。 */
export const BACNET_OBJECT_TYPE_SPECS: readonly BacnetObjectTypeSpec[] = [
  { id: 0, name: "analog-input", aliases: ["ai", "analog-input", "analog_input", "analoginput"], analog: true, binary: false, writable: false },
  { id: 1, name: "analog-output", aliases: ["ao", "analog-output", "analog_output", "analogoutput"], analog: true, binary: false, writable: true },
  { id: 2, name: "analog-value", aliases: ["av", "analog-value", "analog_value", "analogvalue"], analog: true, binary: false, writable: true },
  { id: 3, name: "binary-input", aliases: ["bi", "binary-input", "binary_input", "binaryinput"], analog: false, binary: true, writable: false },
  { id: 4, name: "binary-output", aliases: ["bo", "binary-output", "binary_output", "binaryoutput"], analog: false, binary: true, writable: true },
  { id: 5, name: "binary-value", aliases: ["bv", "binary-value", "binary_value", "binaryvalue"], analog: false, binary: true, writable: true },
]

export interface BacnetPropertySpec {
  readonly id: number
  readonly name: string
  readonly aliases: readonly string[]
}

export const BACNET_PROPERTY_SPECS: readonly BacnetPropertySpec[] = [
  { id: 28, name: "description", aliases: ["description"] },
  { id: 75, name: "object-identifier", aliases: ["object-identifier", "object_identifier", "objectidentifier"] },
  { id: 77, name: "object-name", aliases: ["object-name", "object_name", "objectname"] },
  { id: 79, name: "object-type", aliases: ["object-type", "object_type", "objecttype"] },
  { id: 81, name: "out-of-service", aliases: ["out-of-service", "out_of_service", "outofservice"] },
  { id: 85, name: "present-value", aliases: ["present-value", "present_value", "presentvalue", "pv"] },
  { id: 103, name: "reliability", aliases: ["reliability"] },
  { id: 111, name: "status-flags", aliases: ["status-flags", "status_flags", "statusflags"] },
  { id: 112, name: "system-status", aliases: ["system-status", "system_status", "systemstatus"] },
  { id: 117, name: "units", aliases: ["units"] },
]

const OBJECT_BY_TOKEN: ReadonlyMap<string, BacnetObjectTypeSpec> = new Map(
  BACNET_OBJECT_TYPE_SPECS.flatMap((spec) => [
    [spec.name, spec] as const,
    ...spec.aliases.map((alias) => [alias, spec] as const),
    [String(spec.id), spec] as const,
  ]),
)

const PROPERTY_BY_TOKEN: ReadonlyMap<string, BacnetPropertySpec> = new Map(
  BACNET_PROPERTY_SPECS.flatMap((spec) => [
    [spec.name, spec] as const,
    ...spec.aliases.map((alias) => [alias, spec] as const),
    [String(spec.id), spec] as const,
  ]),
)

export function bacnetObjectTypeSpecOf(token: string): BacnetObjectTypeSpec | undefined {
  return OBJECT_BY_TOKEN.get(token.trim().toLowerCase())
}

export function bacnetPropertySpecOf(token: string): BacnetPropertySpec | undefined {
  return PROPERTY_BY_TOKEN.get(token.trim().toLowerCase())
}

export interface BacnetAddressParts {
  readonly objectType: BacnetObjectTypeSpec
  readonly instance: number
  readonly property: BacnetPropertySpec
  readonly canonical: string
}

/**
 * 解析 BACnet 对象属性地址。
 *
 * 同时接受目录示例的 `analog-input:1/present-value` 与冒号形式
 * `analog-input:1:present-value`；对象类型和属性也接受数字 ID，便于现场点表迁移。
 */
export function parseBacnetAddressParts(raw: string): BacnetAddressParts {
  const text = raw.trim()
  if (text.length === 0) throw invalidAddress(raw, "地址为空")
  let objectText = ""
  let propertyText = ""
  const slash = text.indexOf("/")
  if (slash >= 0) {
    objectText = text.slice(0, slash)
    propertyText = text.slice(slash + 1)
  } else {
    const separatorChar = text.includes(",") ? "," : ":"
    const segments = text.split(separatorChar)
    if (segments.length !== 3) {
      throw invalidAddress(raw, "BACnet 地址应为「对象类型:实例/属性」，例如 analog-input:1/present-value")
    }
    objectText = `${segments[0]!}${separatorChar}${segments[1]!}`
    propertyText = segments[2]!
  }
  const separator = Math.max(objectText.lastIndexOf(":"), objectText.lastIndexOf(","))
  if (separator <= 0) {
    throw invalidAddress(raw, "BACnet 地址缺少对象实例，例如 analog-input:1/present-value")
  }
  const objectToken = objectText.slice(0, separator)
  const instanceText = objectText.slice(separator + 1)
  const objectType = bacnetObjectTypeSpecOf(objectToken)
  if (objectType === undefined) throw invalidAddress(raw, `未知的 BACnet 对象类型：${objectToken}`)
  if (!/^\d+$/u.test(instanceText)) throw invalidAddress(raw, `BACnet 实例号必须是非负整数：${instanceText}`)
  const instance = Number(instanceText)
  if (!Number.isSafeInteger(instance) || instance < 0 || instance > 0x3fffff) {
    throw invalidAddress(raw, `BACnet 实例号必须在 0..4194303：${instanceText}`)
  }
  const property = bacnetPropertySpecOf(propertyText)
  if (property === undefined) throw invalidAddress(raw, `未知的 BACnet 属性：${propertyText}`)
  return {
    objectType,
    instance,
    property,
    canonical: `${objectType.name}:${instance}/${property.name}`,
  }
}

