import { invalidAddress } from "./address.ts"

export interface FanucFieldSpec {
  readonly name: string
  readonly aliases: readonly string[]
  readonly command: number
  readonly offset: number
  readonly width: number
  readonly dataType: string
  readonly text?: boolean
  readonly maxLength?: number
  readonly positionType?: number
  readonly parameterNumber?: number
}

/** FANUC FOCAS / DBP 可直接读取的 CNC 字段；驱动与平台地址共用。 */
export const FANUC_FIELD_SPECS: readonly FanucFieldSpec[] = [
  { name: "status", aliases: ["status", "execution", "run_status", "run-status"], command: 0x0098, offset: 0, width: 2, dataType: "UINT16" },
  { name: "mode", aliases: ["mode"], command: 0x0098, offset: 2, width: 2, dataType: "UINT16" },
  { name: "alarm", aliases: ["alarm", "alarm_code", "alarm-code"], command: 0x0098, offset: 4, width: 2, dataType: "UINT16" },
  { name: "program-name", aliases: ["program-name", "program_name", "program"], command: 0x0026, offset: 0, width: 32, dataType: "STRING", text: true, maxLength: 32 },
  { name: "program-number", aliases: ["program-number", "program_number", "program-no"], command: 0x0080, offset: 4, width: 4, dataType: "INT32" },
  { name: "spindle-speed", aliases: ["spindle-speed", "spindle_speed", "spindle"], command: 0x0095, offset: 0, width: 2, dataType: "INT16" },
  { name: "feed-rate", aliases: ["feed-rate", "feed_rate", "feed"], command: 0x0094, offset: 0, width: 2, dataType: "INT16" },
  { name: "feed-override", aliases: ["feed-override", "feed_override"], command: 0x00a4, offset: 0, width: 2, dataType: "INT16" },
  { name: "speed-override", aliases: ["speed-override", "speed_override"], command: 0x00a4, offset: 2, width: 2, dataType: "INT16" },
  { name: "absolute-position", aliases: ["absolute-position", "absolute_position", "absolute-pos", "absolute"], command: 0x00a2, offset: 0, width: 4, dataType: "INT32", positionType: 0 },
  { name: "machine-position", aliases: ["machine-position", "machine_position", "machine-pos", "machine"], command: 0x00a2, offset: 0, width: 4, dataType: "INT32", positionType: 1 },
  { name: "relative-position", aliases: ["relative-position", "relative_position", "relative-pos", "relative"], command: 0x00a2, offset: 0, width: 4, dataType: "INT32", positionType: 2 },
  { name: "distance-position", aliases: ["distance-position", "distance_position", "distance-pos", "distance"], command: 0x00a2, offset: 0, width: 4, dataType: "INT32", positionType: 3 },
  { name: "parts-count", aliases: ["parts-count", "parts_count"], command: 0x0027, offset: 4, width: 4, dataType: "INT32", parameterNumber: 6711 },
  { name: "running-time", aliases: ["running-time", "running_time"], command: 0x0027, offset: 4, width: 4, dataType: "INT32", parameterNumber: 6751 },
  { name: "cutting-time", aliases: ["cutting-time", "cutting_time"], command: 0x0027, offset: 4, width: 4, dataType: "INT32", parameterNumber: 6752 },
  { name: "sequence-number", aliases: ["sequence-number", "sequence_number", "sequence"], command: 0x0082, offset: 0, width: 4, dataType: "INT32" },
  { name: "tool-number", aliases: ["tool-number", "tool_number", "tool"], command: 0x015d, offset: 0, width: 2, dataType: "INT16" },
]

const BY_TOKEN: ReadonlyMap<string, FanucFieldSpec> = new Map(
  FANUC_FIELD_SPECS.flatMap((spec) => [
    [spec.name, spec] as const,
    ...spec.aliases.map((alias) => [alias, spec] as const),
  ]),
)

export function fanucFieldSpecOf(token: string): FanucFieldSpec | undefined {
  return BY_TOKEN.get(token.trim().toLowerCase())
}

export interface FanucAddressParts {
  readonly field: FanucFieldSpec
  readonly axis: number | undefined
  readonly typeToken: string | undefined
  readonly stringLength: number | undefined
  readonly canonical: string
}

export function parseFanucAddressParts(raw: string): FanucAddressParts {
  const text = raw.trim()
  if (text.length === 0) throw invalidAddress(raw, "地址为空")
  const match = /^([A-Za-z][A-Za-z0-9_-]*)(?:\.(\d+))?(?::([A-Z][A-Z0-9_]*)(?:\((\d+)\))?)?$/u.exec(text)
  if (match === null) {
    throw invalidAddress(raw, "FANUC 地址格式应为「字段[.轴号][:TYPE]」，例如 status:UINT16 / absolute.0:INT32")
  }
  const field = fanucFieldSpecOf(match[1] ?? "")
  if (field === undefined) throw invalidAddress(raw, `不支持的 FANUC 字段：${match[1] ?? ""}`)
  let axis: number | undefined
  if (field.positionType !== undefined) {
    axis = match[2] === undefined ? 0 : Number(match[2])
    if (!Number.isInteger(axis) || axis < 0 || axis > 0xffff) {
      throw invalidAddress(raw, `FANUC 轴号必须在 0..65535：${match[2] ?? ""}`)
    }
  } else if (match[2] !== undefined) {
    throw invalidAddress(raw, `FANUC 字段 ${field.name} 没有轴号`)
  }
  const stringLength = match[4] === undefined ? undefined : Number(match[4])
  if (stringLength !== undefined && (!Number.isInteger(stringLength) || stringLength < 1)) {
    throw invalidAddress(raw, `字符串长度不合法：${match[4] ?? ""}`)
  }
  const canonical = field.positionType === undefined ? field.name : `${field.name}.${axis ?? 0}`
  return { field, axis, typeToken: match[3], stringLength, canonical }
}

