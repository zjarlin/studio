/** MEWTOCOL-COM 的区表。驱动解析与平台地址换算都只读这一份。 */
export interface MewtocolAreaSpec {
  readonly area: string
  readonly protocolArea: string
  readonly bit: boolean
  readonly writable: boolean
  readonly maxOffset: number
}

export const MEWTOCOL_AREA_SPECS: Readonly<Record<string, MewtocolAreaSpec>> = {
  DT: { area: "DT", protocolArea: "D", bit: false, writable: true, maxOffset: 99_999 },
  D: { area: "DT", protocolArea: "D", bit: false, writable: true, maxOffset: 99_999 },
  LD: { area: "LD", protocolArea: "L", bit: false, writable: true, maxOffset: 99_999 },
  FL: { area: "FL", protocolArea: "F", bit: false, writable: true, maxOffset: 99_999 },
  F: { area: "FL", protocolArea: "F", bit: false, writable: true, maxOffset: 99_999 },
  X: { area: "X", protocolArea: "X", bit: true, writable: false, maxOffset: 9_999 },
  Y: { area: "Y", protocolArea: "Y", bit: true, writable: true, maxOffset: 9_999 },
  R: { area: "R", protocolArea: "R", bit: true, writable: true, maxOffset: 9_999 },
  T: { area: "T", protocolArea: "T", bit: true, writable: false, maxOffset: 9_999 },
  C: { area: "C", protocolArea: "C", bit: true, writable: false, maxOffset: 9_999 },
  L: { area: "L", protocolArea: "L", bit: true, writable: true, maxOffset: 9_999 },
}

export function mewtocolAreaSpecOf(area: string): MewtocolAreaSpec | undefined {
  return MEWTOCOL_AREA_SPECS[area.toUpperCase()]
}

