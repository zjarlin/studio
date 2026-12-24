export type MtsicsValueKind = "weight" | "status" | "tare" | "zero" | "tare-clear" | "reset" | "identify"

export interface MtsicsAddressSpec {
  readonly name: string
  readonly aliases: readonly string[]
  readonly kind: MtsicsValueKind
  readonly readable: boolean
  readonly writable: boolean
}

/** MT-SICS 点位词汇表；驱动解析和平台地址换算共用。 */
export const MTSICS_ADDRESS_SPECS: readonly MtsicsAddressSpec[] = [
  { name: "net", aliases: ["net", "net_weight", "net-weight", "weight"], kind: "weight", readable: true, writable: false },
  { name: "stable", aliases: ["stable", "stable_flag", "stable-flag", "status"], kind: "status", readable: true, writable: false },
  { name: "tare", aliases: ["tare", "tare_weight", "tare-weight"], kind: "tare", readable: false, writable: true },
  { name: "zero", aliases: ["zero", "zero_command", "zero-command"], kind: "zero", readable: false, writable: true },
  { name: "tare-clear", aliases: ["tare_clear", "tare-clear", "tac"], kind: "tare-clear", readable: false, writable: true },
  { name: "reset", aliases: ["reset"], kind: "reset", readable: false, writable: true },
  { name: "identify", aliases: ["identify", "identification", "id"], kind: "identify", readable: true, writable: false },
]

const BY_TOKEN: ReadonlyMap<string, MtsicsAddressSpec> = new Map(
  MTSICS_ADDRESS_SPECS.flatMap((spec) => [
    [spec.name, spec] as const,
    ...spec.aliases.map((alias) => [alias, spec] as const),
  ]),
)

export function mtsicsAddressSpecOf(token: string): MtsicsAddressSpec | undefined {
  return BY_TOKEN.get(token.trim().toLowerCase())
}

