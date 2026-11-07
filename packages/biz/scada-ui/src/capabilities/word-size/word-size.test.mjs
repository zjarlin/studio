import assert from 'node:assert/strict'
import test from 'node:test'
import {
  WORD_SIZES,
  addExact64,
  addressSpaceBytes,
  bytesToUnit,
  capacityPlan,
  compare64,
  createIdGenerator,
  exceeds32Bit,
  fitsInRange,
  multiplyExact64,
  requiredBits,
  subtractExact64
} from './word-size.mjs'

// 白皮书 §5.2.4 64 位计算：更大范围的整数运算与超大内存管理能力。

test('字长范围定义正确（32/64 位、有符号/无符号）', () => {
  assert.equal(WORD_SIZES.INT32.max, 2147483647n)
  assert.equal(WORD_SIZES.INT32.min, -2147483648n)
  assert.equal(WORD_SIZES.UINT32.max, 4294967295n)
  assert.equal(WORD_SIZES.INT64.max, 9223372036854775807n)
  assert.equal(WORD_SIZES.UINT64.max, 18446744073709551615n)
})

test('fitsInRange 按范围判定，支持字符串/数字/BigInt 入参', () => {
  assert.equal(fitsInRange(2147483647, 'INT32'), true)
  assert.equal(fitsInRange(2147483648, 'INT32'), false)
  assert.equal(fitsInRange('9223372036854775807', 'INT64'), true)
  assert.equal(fitsInRange(2n ** 63n, 'INT64'), false)
  assert.throws(() => fitsInRange(1, 'NOPE'), /未知字长/)
})

test('requiredBits/exceeds32Bit 划分 32 位与 64 位边界', () => {
  // 32 位可表示（有符号或无符号）
  assert.equal(requiredBits(2147483647), 32)
  assert.equal(requiredBits(4294967295), 32)
  assert.equal(exceeds32Bit(4294967295), false)
  // 超出 32 位 → 需要 64 位
  assert.equal(requiredBits(4294967296), 64)
  assert.equal(requiredBits(10n ** 18n), 64)
  assert.equal(exceeds32Bit(4294967296), true)
  // 超出 64 位被拒绝
  assert.throws(() => requiredBits(2n ** 64n), /超出 64 位范围/)
})

test('64 位精确算术在范围内返回精确结果', () => {
  assert.equal(addExact64(2147483647, 1).toString(), '2147483648')
  assert.equal(subtractExact64(0, 2147483648).toString(), '-2147483648')
  assert.equal(multiplyExact64(2n ** 40n, 2n ** 20n).toString(), (2n ** 60n).toString())
})

test('64 位算术溢出被拒绝而非静默回绕', () => {
  assert.throws(() => addExact64('9223372036854775807', 1), /加法溢出 64 位范围/)
  assert.throws(() => subtractExact64('-9223372036854775808', 1), /减法溢出 64 位范围/)
  assert.throws(() => multiplyExact64(2n ** 40n, 2n ** 40n), /乘法溢出 64 位范围/)
})

test('64 位算术拒绝小数与非数值', () => {
  assert.throws(() => addExact64(1.5, 1), /不接受小数/)
  assert.throws(() => addExact64(Number.POSITIVE_INFINITY, 1), /非法数值/)
  assert.throws(() => addExact64({}, 1), /无法转换为 64 位整数/)
})

test('compare64 对超出双精度安全整数的取值仍精确比较', () => {
  assert.equal(compare64(1, 2), -1)
  assert.equal(compare64(2, 2), 0)
  assert.equal(compare64(3, 2), 1)
  // 2^53 与 2^53+1 在 Number 下相等，BigInt 下正确区分
  assert.equal(compare64('9007199254740993', '9007199254740992'), 1)
})

test('64 位标识生成器：单调递增且落在 64 位范围', () => {
  const generator = createIdGenerator({ nodeId: 3 })
  const first = generator.next(1700000000000)
  const second = generator.next(1700000000001)
  assert.equal(fitsInRange(first, WORD_SIZES.INT64), true)
  assert.equal(fitsInRange(second, WORD_SIZES.INT64), true)
  assert.equal(compare64(second, first), 1)
})

test('64 位标识可反解出时间戳、节点与序号', () => {
  const generator = createIdGenerator({ nodeId: 5, sequenceBits: 12 })
  const id = generator.next(1700000000000)
  const parts = generator.decompose(id)
  assert.equal(parts.millis, 1700000000000)
  assert.equal(parts.node, 5)
  assert.equal(parts.sequence, 0)
  const nextId = generator.next(1700000000000)
  assert.equal(generator.decompose(nextId).sequence, 1)
})

test('64 位标识生成器校验位宽与时钟回拨', () => {
  const generator = createIdGenerator({ nodeId: 0 })
  assert.throws(() => createIdGenerator({ nodeBits: -1 }), /节点位宽/)
  assert.throws(() => createIdGenerator({ sequenceBits: 0 }), /序号位宽/)
  assert.throws(() => createIdGenerator({ nodeBits: 40, sequenceBits: 30 }), /位宽之和超过 63 位/)
  assert.throws(() => createIdGenerator({ nodeId: 99999 }), /节点编号超出/)
  generator.next(1000)
  assert.throws(() => generator.next(999), /时钟回拨/)
})

test('同一毫秒序号用尽时推进到下一毫秒而非重复', () => {
  const generator = createIdGenerator({ nodeId: 0, sequenceBits: 2 }) // 每毫秒最多 4 个
  const ids = [0, 1, 2, 3, 4].map(() => generator.next(1700000000000))
  const unique = new Set(ids.map((id) => id.toString()))
  assert.equal(unique.size, ids.length)
  // 第 5 个已推进到下一毫秒
  assert.equal(generator.decompose(ids[4]).millis, 1700000000001)
})

test('地址空间按位宽计算：48 位即 256TB 字节数', () => {
  assert.equal(addressSpaceBytes(32).toString(), (2n ** 32n).toString())
  assert.equal(addressSpaceBytes(48).toString(), (2n ** 48n).toString())
  assert.equal(bytesToUnit(addressSpaceBytes(48), 'TB'), 256)
  assert.equal(bytesToUnit(addressSpaceBytes(40), 'GB'), 1024)
  assert.throws(() => addressSpaceBytes(0), /地址位宽/)
  assert.throws(() => addressSpaceBytes(65), /地址位宽/)
  assert.throws(() => bytesToUnit(1, 'NOPE'), /未知单位/)
})

test('容量规划：48 位地址空间可索引远超 32 位上限的位号数量', () => {
  const plan = capacityPlan({ bytesPerIndex: 64, memoryBytes: addressSpaceBytes(48) })
  assert.ok(plan.maxIndexablePoints > Number(WORD_SIZES.UINT32.max))
  assert.equal(plan.indexFits32Bit, false)
  // 小内存场景下 32 位索引仍足够。
  const small = capacityPlan({ bytesPerIndex: 64, memoryBytes: 1024n ** 3n })
  assert.equal(small.indexFits32Bit, true)
})

test('综合场景：千万级测点标识与超 32 位索引在 64 位下精确无溢出', () => {
  // 千万级测点本身仍在 32 位无符号范围内，但全局唯一标识与更大索引必须走 64 位。
  const points = 10_000_000
  assert.equal(exceeds32Bit(points), false)
  const beyond = 4294967296 // 2^32，超出 32 位无符号上限
  assert.equal(requiredBits(beyond), 64)
  assert.equal(exceeds32Bit(beyond), true)
  // 用 64 位标识标记这些测点：连续生成且不溢出，且可精确比较大小。
  const generator = createIdGenerator({ nodeId: 1 })
  let previous = generator.next(1700000000000)
  let id = previous
  for (let index = 1; index < 1000; index += 1) {
    id = generator.next(1700000000000 + index)
    assert.equal(compare64(id, previous), 1)
    previous = id
  }
  assert.equal(fitsInRange(id, WORD_SIZES.INT64), true)
})
