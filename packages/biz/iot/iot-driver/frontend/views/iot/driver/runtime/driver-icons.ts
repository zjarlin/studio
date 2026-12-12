/**
 * 驱动族与驱动图标。
 *
 * ## 为什么按协议名前缀推导，而不是让作者填
 *
 * 图标是**识别**用的，不是配置项：同一个 Modbus 驱动不该一会儿蓝一会儿灰，
 * 作者改协议名时图标也要跟着走。所以族只由协议名前缀决定，不落库、不进 VO、
 * 也不允许作者覆盖 —— 数据库里多一个 `icon` 字段就多一份会漂移的真相。
 *
 * ## 为什么是几何字形而不是品牌 logo 位图
 *
 * 图标要跟主题一起变（浅色 / 深色、选中 / 悬停），位图做不到；仓里也没有这些
 * 厂商的授权资产。这里用「品牌色 + 可辨识的几何字形」：三菱的三颗菱形、
 * Modbus 的寄存器总线、欧姆龙的同心环、GE 的 G 形开口环……在 20px 上仍分得开。
 */

/** 字形里的一条路径；`stroke` 有值时按描边画（环、曲线），否则按填充画。 */
export interface DriverGlyphShape {
  readonly d: string
  readonly stroke?: number
}

export interface DriverFamily {
  readonly key: DriverFamilyKey
  /** 完整族名，卡片与筛选按钮的提示文案。 */
  readonly label: string
  /** 卡片上的短标注（厂商 / 协议缩写）。 */
  readonly short: string
  /** 品牌色；图标底色与顶边由它派生，见 `withAlphaOf()`。 */
  readonly color: string
  readonly glyph: readonly DriverGlyphShape[]
}

/** 族的展示顺序：自定义在最前（作者刚写的那条最该被看见），其后按厂商。 */
export const DRIVER_FAMILY_ORDER = [
  'custom',
  'modbus',
  'siemens',
  'melsec',
  'omron',
  'ge',
  'meter',
  'power',
  'opcua',
  'mqtt'
] as const

export type DriverFamilyKey = (typeof DRIVER_FAMILY_ORDER)[number]

const FAMILIES: Readonly<Record<DriverFamilyKey, DriverFamily>> = {
  custom: {
    key: 'custom',
    label: '自定义驱动',
    short: '自定义',
    color: '#6E56CF',
    glyph: [
      { d: 'M9.9 7.3 4.7 12l5.2 4.7 1.5-1.7L7.9 12l3.5-3Z' },
      { d: 'M14.1 7.3 19.3 12l-5.2 4.7-1.5-1.7 3.5-3Z' }
    ]
  },
  modbus: {
    key: 'modbus',
    label: 'Modbus',
    short: 'Modbus',
    color: '#1F4FD8',
    // 一条总线 + 三台挂在总线上的从站：比「寄存器条」更像现场接线，
    // 也不会在 20px 上被读成字母 F。
    glyph: [
      { d: 'M3.4 4.6h17.2v2.2H3.4Z' },
      { d: 'M5.1 6.8h1.8v3.4H5.1Z' },
      { d: 'M11.1 6.8h1.8v3.4h-1.8Z' },
      { d: 'M17.1 6.8h1.8v3.4h-1.8Z' },
      { d: 'M3.4 10.2h5.2v8.2H3.4Z' },
      { d: 'M9.4 10.2h5.2v8.2H9.4Z' },
      { d: 'M15.4 10.2h5.2v8.2h-5.2Z' }
    ]
  },
  siemens: {
    key: 'siemens',
    label: 'Siemens S7',
    short: 'S7',
    color: '#009C9C',
    glyph: [
      {
        d: 'M16.6 6.9c-1.2-1.5-3.5-2-5.4-1.2-1.9.8-2.8 3-1.9 4.7.8 1.5 2.7 1.6 4.2 2.1 1.8.6 3.1 2 2.7 3.8-.5 2.2-3.3 3.3-5.3 2.4-1-.4-1.8-1.1-2.4-2',
        stroke: 2.3
      }
    ]
  },
  melsec: {
    key: 'melsec',
    label: '三菱 MELSEC',
    short: 'MELSEC',
    color: '#E60012',
    glyph: [
      { d: 'M12 2.9 15.5 6.4 12 9.9 8.5 6.4Z' },
      { d: 'M6.2 10.1 9.7 13.6 6.2 17.1 2.7 13.6Z' },
      { d: 'M17.8 10.1 21.3 13.6 17.8 17.1 14.3 13.6Z' }
    ]
  },
  omron: {
    key: 'omron',
    label: '欧姆龙 FINS',
    short: 'FINS',
    color: '#0E6FBF',
    glyph: [
      { d: 'M12 3.6a8.4 8.4 0 1 1 0 16.8 8.4 8.4 0 0 1 0-16.8Z', stroke: 2.2 },
      { d: 'M12 9.4a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 0 1 0-5.2Z' }
    ]
  },
  ge: {
    key: 'ge',
    label: 'GE SRTP',
    short: 'SRTP',
    color: '#1E3A8A',
    glyph: [{ d: 'M17.4 5.6a8.4 8.4 0 1 0 3 6.4h-6.4', stroke: 2.3 }]
  },
  meter: {
    key: 'meter',
    label: '表计 DL/T 645 · CJ/T 188',
    short: '表计',
    color: '#0E8A7B',
    // 表盘：外圈 + 一根指向右上的指针 + 底部刻度。比「电表箱」在 20px 上更分得开。
    glyph: [
      { d: 'M12 3.4a8.6 8.6 0 1 1 0 17.2 8.6 8.6 0 0 1 0-17.2Z', stroke: 1.9 },
      { d: 'M12 12l4.2-4.6', stroke: 1.9 },
      { d: 'M8.2 16.4h7.6', stroke: 1.6 }
    ]
  },
  power: {
    key: 'power',
    label: '电力远动 IEC 60870-5-104',
    short: 'IEC 104',
    color: '#C2410C',
    // 电流符号：远动是「送电」语义，用闪电比用铁塔在 20px 上更清楚。
    glyph: [{ d: 'M13.6 3.2 6.9 13.2h4.1l-1.3 7.6 7-10.6h-4.2Z' }]
  },
  opcua: {
    key: 'opcua',
    label: 'OPC UA',
    short: 'OPC UA',
    color: '#3B6EA5',
    glyph: [
      { d: 'M12 3.2 19.6 7.6v8.8L12 20.8 4.4 16.4V7.6Z', stroke: 1.9 },
      { d: 'M12 9.6a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8Z' }
    ]
  },
  mqtt: {
    key: 'mqtt',
    label: 'MQTT',
    short: 'MQTT',
    color: '#7C3AED',
    glyph: [
      { d: 'M6.4 4.4a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Z' },
      { d: 'M17.6 8.2a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Z' },
      { d: 'M12 15a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6Z' },
      { d: 'M8.4 6.6 15.6 10.5', stroke: 1.6 },
      { d: 'M16.6 12.6 13.4 15.4', stroke: 1.6 }
    ]
  }
}

/**
 * 前缀 → 族。顺序有意义：`s7` 这类短前缀必须排在更宽的规则之前，
 * 否则有一天加一条 `s*` 规则会把 S7 抢走。
 */
const FAMILY_RULES: readonly { readonly key: Exclude<DriverFamilyKey, 'custom'>; readonly pattern: RegExp }[] = [
  { key: 'modbus', pattern: /^(modbus|mb[-_])/ },
  { key: 'siemens', pattern: /^(siemens|s7[-_]|s7$)/ },
  { key: 'melsec', pattern: /^(melsec|mc[-_])/ },
  { key: 'omron', pattern: /^(omron|fins[-_]|fins$)/ },
  { key: 'ge', pattern: /^(ge[-_]|srtp)/ },
  // 表计与远动是**内置**驱动（645 / 188 在 plc4x 栈，104 在订阅栈），
  // 没有这两条规则时它们会落到 `custom`，页面上显示成「自定义驱动」并和作者
  // 自己写的源码驱动混在一个筛选里 —— 内置驱动被标成自定义，是纯粹的误读。
  { key: 'meter', pattern: /^(dlt[-_]?645|cjt[-_]?188)/ },
  { key: 'power', pattern: /^(iec[-_]?60870|iec[-_]?104|iec104)/ },
  { key: 'opcua', pattern: /^opc[-_]?ua/ },
  { key: 'mqtt', pattern: /^mqtt/ }
]

/**
 * 协议名 → 驱动族。
 *
 * 未知协议一律落 `custom`：它是「作者自己的实现」，不是错误状态，
 * 所以不给它一个「未知」的灰色问号。
 */
export function driverFamilyOf(protocol: string): DriverFamily {
  const name = protocol.trim().toLowerCase()
  for (const rule of FAMILY_RULES) {
    if (rule.pattern.test(name)) {
      return FAMILIES[rule.key]
    }
  }
  return FAMILIES.custom
}

/** 族在墙上的排序权重；列表里只出现一次的族不改变彼此的相对顺序。 */
export function driverFamilyRankOf(protocol: string): number {
  return DRIVER_FAMILY_ORDER.indexOf(driverFamilyOf(protocol).key)
}

export interface DriverFamilyCount {
  readonly family: DriverFamily
  readonly count: number
}

/**
 * 筛选条上的族计数：只返回**当前有驱动**的族，顺序固定。
 *
 * 空族不进筛选条 —— 点了只会得到空列表，是纯粹的噪音。
 */
export function familyCountsOf(protocols: readonly string[]): DriverFamilyCount[] {
  const counts = new Map<DriverFamilyKey, number>()
  for (const protocol of protocols) {
    const key = driverFamilyOf(protocol).key
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return DRIVER_FAMILY_ORDER.flatMap((key) => {
    const count = counts.get(key) ?? 0
    return count === 0 ? [] : [{ family: FAMILIES[key], count }]
  })
}

/**
 * `#RRGGBB` + 透明度 → `rgba()`。
 *
 * 不用 `color-mix()`：它在旧版 Chromium / 内嵌 WebView 上会整条声明失效，
 * 症状是图标底色直接消失（比颜色略偏严重得多）。
 */
export function withAlphaOf(color: string, alpha: number): string {
  const hex = color.replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    return color
  }
  const red = Number.parseInt(hex.slice(0, 2), 16)
  const green = Number.parseInt(hex.slice(2, 4), 16)
  const blue = Number.parseInt(hex.slice(4, 6), 16)
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}
