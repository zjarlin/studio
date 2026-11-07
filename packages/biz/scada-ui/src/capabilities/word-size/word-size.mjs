// 64 位计算（白皮书 §5.2.4）：原生 64 位软件充分利用 64 位 CPU 与操作系统的整数范围
// 与超大内存管理能力。内核负责 64 位整数范围、精确算术（溢出检测）、64 位标识生成与
// 地址空间容量计算；纯计算，不接触 DOM、网络与后端。

/** 字长与整数范围。32 位无法覆盖的取值在 64 位下仍然精确。 */
export const WORD_SIZES = {
  INT32: { bits: 32, signed: true, min: -(2n ** 31n), max: 2n ** 31n - 1n },
  UINT32: { bits: 32, signed: false, min: 0n, max: 2n ** 32n - 1n },
  INT64: { bits: 64, signed: true, min: -(2n ** 63n), max: 2n ** 63n - 1n },
  UINT64: { bits: 64, signed: false, min: 0n, max: 2n ** 64n - 1n }
}

/** 判断取值是否落在某字长的范围内。 */
export function fitsInRange(value, range = WORD_SIZES.INT64) {
  const number = toBigInt(value)
  const spec = typeof range === 'string' ? WORD_SIZES[range] : range
  if (!spec) throw new Error(`未知字长：${range}`)
  return number >= spec.min && number <= spec.max
}

/**
 * 判定取值需要的最小字长：32 位够用返回 32，否则 64。
 * 这正是白皮书「32 位软件已不能发挥硬件性能」的量化边界。
 */
export function requiredBits(value) {
  const number = toBigInt(value)
  if (number >= 0n && number <= WORD_SIZES.UINT32.max) return 32
  if (number >= WORD_SIZES.INT32.min && number <= WORD_SIZES.INT32.max) return 32
  if (fitsInRange(number, WORD_SIZES.INT64) || fitsInRange(number, WORD_SIZES.UINT64)) return 64
  throw new Error(`取值超出 64 位范围：${value}`)
}

/** 32 位能否精确表示该取值；不能即需要 64 位。 */
export function exceeds32Bit(value) {
  return requiredBits(value) === 64
}

/** 精确加法：按 64 位有符号范围检测溢出，超过则拒绝（不静默回绕）。 */
export function addExact64(left, right) {
  return check64(toBigInt(left) + toBigInt(right), '加法')
}

/** 精确减法。 */
export function subtractExact64(left, right) {
  return check64(toBigInt(left) - toBigInt(right), '减法')
}

/** 精确乘法。 */
export function multiplyExact64(left, right) {
  return check64(toBigInt(left) * toBigInt(right), '乘法')
}

/**
 * 大小比较：返回 -1/0/1。使用 BigInt 避免 64 位标识超出双精度安全整数后的精度丢失。
 */
export function compare64(left, right) {
  const a = toBigInt(left)
  const b = toBigInt(right)
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * 创建 64 位标识生成器（雪花式：时间戳 | 节点 | 序号）。
 * 整个标识落在 64 位有符号范围内，便于数据库 BIGINT 存储与排序。
 * @param options.epochMillis 起始时间；@param options.nodeBits 节点位宽；@param options.sequenceBits 序号位宽
 */
export function createIdGenerator(options = {}) {
  const epoch = BigInt(options.epochMillis ?? 1609459200000) // 2021-01-01
  const nodeBits = Number(options.nodeBits ?? 10)
  const sequenceBits = Number(options.sequenceBits ?? 12)
  if (!Number.isInteger(nodeBits) || nodeBits < 0) throw new Error('节点位宽必须是非负整数')
  if (!Number.isInteger(sequenceBits) || sequenceBits < 1) throw new Error('序号位宽必须是正整数')
  const timestampBits = 63 - nodeBits - sequenceBits
  if (timestampBits < 1) throw new Error('位宽之和超过 63 位，无法放入 64 位有符号整数')
  const nodeMax = (1n << BigInt(nodeBits)) - 1n
  const sequenceMax = (1n << BigInt(sequenceBits)) - 1n
  const node = BigInt(options.nodeId ?? 0)
  if (node < 0n || node > nodeMax) throw new Error(`节点编号超出 ${nodeBits} 位范围`)

  let lastMillis = -1n
  let sequence = 0n

  return {
    /** 生成下一个 64 位标识。 */
    next(nowMillis = Date.now()) {
      let millis = BigInt(nowMillis)
      if (millis < lastMillis) throw new Error('时钟回拨，拒绝生成标识以保证单调递增')
      if (millis === lastMillis) {
        sequence += 1n
        if (sequence > sequenceMax) {
          // 同一毫秒序号用尽：等待下一毫秒（这里以推进时间戳代替忙等）。
          millis += 1n
          sequence = 0n
        }
      } else {
        sequence = 0n
      }
      lastMillis = millis
      const id = ((millis - epoch) << BigInt(nodeBits + sequenceBits)) | (node << BigInt(sequenceBits)) | sequence
      return id
    },
    /** 反解标识的组成部分，便于排障。 */
    decompose(id) {
      const value = toBigInt(id)
      const seq = value & sequenceMax
      const nodePart = (value >> BigInt(sequenceBits)) & nodeMax
      const millis = (value >> BigInt(nodeBits + sequenceBits)) + epoch
      return { millis: Number(millis), node: Number(nodePart), sequence: Number(seq) }
    },
    /** 生成器位宽配置。 */
    layout() {
      return { epochMillis: Number(epoch), timestampBits, nodeBits, sequenceBits, max: WORD_SIZES.INT64.max }
    }
  }
}

/**
 * 地址空间字节数：2^addressBits。x86-64 实际使用 48 位虚拟地址，
 * 白皮书即据此给出「支持内存最高可达 48TB」量级的能力描述。
 */
export function addressSpaceBytes(addressBits) {
  const bits = Number(addressBits)
  if (!Number.isInteger(bits) || bits < 1 || bits > 64) throw new Error('地址位宽必须在 1..64')
  return 1n << BigInt(bits)
}

/** 字节数换算为更直观的单位。 */
export function bytesToUnit(bytes, unit = 'TB') {
  const value = toBigInt(bytes)
  const factors = { B: 1n, KB: 1024n, MB: 1024n ** 2n, GB: 1024n ** 3n, TB: 1024n ** 4n, PB: 1024n ** 5n }
  const factor = factors[unit]
  if (!factor) throw new Error(`未知单位：${unit}`)
  return Number(value) / Number(factor)
}

/**
 * 容量规划：单机可寻址的上限位号数量（每个位号按索引占用计算），
 * 用于说明 64 位索引足以覆盖白皮书的千万级测点容量。
 * @param options.bytesPerIndex 每个索引占用字节；@param options.memoryBytes 可用内存
 */
export function capacityPlan(options = {}) {
  const bytesPerIndex = Number(options.bytesPerIndex ?? 64)
  if (!(bytesPerIndex > 0)) throw new Error('索引占用必须为正数')
  const memoryBytes = toBigInt(options.memoryBytes ?? addressSpaceBytes(48))
  return {
    memoryBytes,
    bytesPerIndex,
    maxIndexablePoints: Number(memoryBytes / BigInt(Math.ceil(bytesPerIndex))),
    // 索引序号必须落在 64 位范围：千万级测点远超 32 位上限。
    indexFits32Bit: Number(memoryBytes / BigInt(Math.ceil(bytesPerIndex))) <= Number(WORD_SIZES.UINT32.max)
  }
}

function check64(value, label) {
  if (!fitsInRange(value, WORD_SIZES.INT64)) throw new Error(`${label}溢出 64 位范围：${value}`)
  return value
}

function toBigInt(value) {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`非法数值：${value}`)
    if (!Number.isInteger(value)) throw new Error(`64 位整数运算不接受小数：${value}`)
    return BigInt(value)
  }
  if (typeof value === 'string') return BigInt(value)
  throw new Error(`无法转换为 64 位整数：${value}`)
}
