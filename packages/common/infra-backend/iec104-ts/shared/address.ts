/**
 * 点位地址：104 的点位就是**信息对象地址（IOA）**，没有区、没有位号。
 *
 * 两种写法：
 * - `3001`：只有 IOA；
 * - `1/4001`：`<类型标识>/<IOA>`（平台目录示例就是 `1/4001`）。
 *
 * 类型标识（1..127）**只作说明**，不参与解析与校验：同一个 IOA 在子站上到底发
 * M_SP_NA_1 还是 M_ME_NC_1 由子站决定，点表写死类型只会制造「声明 FLOAT32、
 * 对端发单点」这类假故障。真正解出来的类型看 ASDU，值看 `rawValue`。
 *
 * 公共地址不在地址里：一条连接 = 一个子站，CA 由连接参数 `common-address` 决定。
 */
export class Iec104AddressError extends Error {
  readonly code = 'INVALID_ADDRESS'

  constructor(message: string) {
    super(message)
    this.name = 'Iec104AddressError'
  }
}

/** IOA 上限：3 字节。0 保留给「整个站」，不能当点位地址。 */
export const IOA_MAX = 0xffffff
/** 类型标识上限：1 字节里合法的是 1..127（128 以上是私有/保留）。 */
export const TYPE_ID_MAX = 127

/** 命令阶段：选择（S/E=1）与执行（S/E=0）。 */
export type CommandPhase = 'select' | 'execute'

/**
 * 写地址：`<命令类型>/<IOA>`，命令类型只接受本包实现的四种：
 *
 * - `45` 单点遥控（C_SC_NA_1）；
 * - `46` 双点遥控（C_DC_NA_1）；
 * - `50` 短浮点设定值（C_SE_NC_1）；
 * - `103` 时钟同步（C_CS_NA_1，IOA 固定 0）。
 *
 * 为什么写地址必须带命令类型，而读地址的类型只是注释：同一个 IOA 上「遥信」和
 * 「遥控」是两个不同的信息对象，读方向由子站决定用哪种类型，写方向必须由点表
 * 明确「要发哪一种命令」—— 把单点遥控发到双点机构上，机构不会动，子站也可能
 * 回一个「成功」。
 */
export const COMMAND_TYPE_IDS: ReadonlySet<number> = new Set([45, 46, 50, 103])

export interface Iec104CommandAddress {
  readonly typeId: number
  readonly ioa: number
}

export function parseCommandAddress(text: string): Iec104CommandAddress {
  const trimmed = text.trim()
  const slash = trimmed.indexOf('/')
  if (slash < 0) {
    throw new Iec104AddressError(
      `104 写地址必须写成 <命令类型>/<IOA>（例如 45/6001 单点遥控、50/6101 设定值、103/0 时钟同步）：${text}`,
    )
  }
  const typeId = integerOf(trimmed.slice(0, slash), '104 命令类型', 1, TYPE_ID_MAX)
  if (!COMMAND_TYPE_IDS.has(typeId)) {
    throw new Iec104AddressError(
      `104 不支持的写命令类型 ${typeId}（可用：45 单点遥控 / 46 双点遥控 / 50 短浮点设定值 / 103 时钟同步）`,
    )
  }
  const ioa = integerOf(trimmed.slice(slash + 1), '104 信息对象地址', 0, IOA_MAX)
  if (typeId === 103 && ioa !== 0) {
    throw new Iec104AddressError(`104 时钟同步的 IOA 固定为 0：${text}`)
  }
  if (typeId !== 103 && ioa === 0) {
    throw new Iec104AddressError(`104 命令的 IOA 不能为 0：${text}`)
  }
  return { typeId, ioa }
}

function integerOf(text: string, label: string, min: number, max: number): number {
  if (!/^\d+$/u.test(text)) {
    throw new Iec104AddressError(`${label}必须是十进制整数：${text}`)
  }
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Iec104AddressError(`${label}必须在 ${min}..${max}：${text}`)
  }
  return value
}

export function parseIoa(text: string): number {
  const trimmed = text.trim()
  if (trimmed === '') {
    throw new Iec104AddressError('104 点位地址不能为空（应为信息对象地址，例如 3001 或 1/4001）')
  }
  const slash = trimmed.indexOf('/')
  if (slash < 0) {
    return integerOf(trimmed, '104 信息对象地址', 1, IOA_MAX)
  }
  if (trimmed.indexOf('/', slash + 1) >= 0) {
    throw new Iec104AddressError(`104 点位地址最多一个斜杠（类型标识/信息对象地址）：${text}`)
  }
  // 类型标识只校验范围，不参与后续解析。
  integerOf(trimmed.slice(0, slash), '104 类型标识', 1, TYPE_ID_MAX)
  return integerOf(trimmed.slice(slash + 1), '104 信息对象地址', 1, IOA_MAX)
}
