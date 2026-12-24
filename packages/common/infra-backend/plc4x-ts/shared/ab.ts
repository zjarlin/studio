import { invalidAddress } from "./address.ts"

export interface AbCipTypeSpec {
  readonly code: number
  readonly name: string
  readonly aliases: readonly string[]
  readonly width: number
  readonly dataType?: string
}

/** EtherNet/IP CIP 常用原子类型的唯一词汇表。 */
export const AB_CIP_TYPE_SPECS: readonly AbCipTypeSpec[] = [
  { code: 0xa0, name: "string", aliases: ["string"], width: -1, dataType: "string" },
  { code: 0xc1, name: "bool", aliases: ["bool", "boolean"], width: 1, dataType: "bool" },
  { code: 0xc2, name: "sint", aliases: ["sint", "int8"], width: 1, dataType: "byte" },
  { code: 0xc3, name: "int", aliases: ["int", "int16"], width: 2, dataType: "int16" },
  { code: 0xc4, name: "dint", aliases: ["dint", "int32"], width: 4, dataType: "int32" },
  { code: 0xc5, name: "lint", aliases: ["lint", "int64"], width: 8, dataType: "int64" },
  { code: 0xc6, name: "usint", aliases: ["usint", "uint8", "byte"], width: 1, dataType: "byte" },
  { code: 0xc7, name: "uint", aliases: ["uint", "uint16"], width: 2, dataType: "uint16" },
  { code: 0xc8, name: "udint", aliases: ["udint", "uint32"], width: 4, dataType: "uint32" },
  { code: 0xc9, name: "ulint", aliases: ["ulint", "uint64"], width: 8, dataType: "uint64" },
  { code: 0xca, name: "real", aliases: ["real", "float", "float32"], width: 4, dataType: "float" },
  { code: 0xcb, name: "lreal", aliases: ["lreal", "double", "float64"], width: 8, dataType: "double" },
]

const BY_CODE: ReadonlyMap<number, AbCipTypeSpec> = new Map(
  AB_CIP_TYPE_SPECS.map((spec) => [spec.code, spec] as const),
)

const BY_TOKEN: ReadonlyMap<string, AbCipTypeSpec> = new Map(
  AB_CIP_TYPE_SPECS.flatMap((spec) => [
    [spec.name, spec] as const,
    ...spec.aliases.map((alias) => [alias, spec] as const),
  ]),
)

export function abCipTypeSpecOfCode(code: number): AbCipTypeSpec | undefined {
  return BY_CODE.get(code)
}

export function abCipTypeSpecOf(token: string): AbCipTypeSpec | undefined {
  return BY_TOKEN.get(token.trim().toLowerCase())
}

export interface AbTagText {
  readonly tag: string
  readonly type?: AbCipTypeSpec
  readonly typeToken?: string
}

/** 拆出可选的末尾 `:FLOAT32` 类型后缀；其他冒号仍属于 tag 名。 */
export function parseAbTagText(raw: string): AbTagText {
  const text = raw.trim()
  if (text.length === 0) throw invalidAddress(raw, "EtherNet/IP tag 名为空")
  const match = /^(.*):([A-Za-z][A-Za-z0-9_]*)$/u.exec(text)
  const type = match === null ? undefined : abCipTypeSpecOf(match[2] ?? "")
  if (match !== null && type !== undefined) {
    const tag = (match[1] ?? "").trim()
    if (tag.length === 0) throw invalidAddress(raw, "EtherNet/IP tag 名为空")
    return { tag, type, ...(match[2] === undefined ? {} : { typeToken: match[2] }) }
  }
  return { tag: text }
}

