/**
 * 旧协议主键的生成与解析。
 *
 * Kotlin 侧主键是 `BaseSnowflakeId` —— `@GeneratedValue(generatorType = SnowflakeIdGenerator::class)`
 * （`lib/common/database/persistence` 的 `BaseSnowflakeId.kt`），由 `io.snowflake`
 * 产出 64 位整数。`system_role` / `system_menu` 这些表的 `id` 列**没有 DEFAULT**，
 * 插入时的值只能来自应用层，所以 TS 侧必须自己生成，否则 `INSERT` 直接撞 `NOT NULL`。
 *
 * ## 为什么 TS 不照抄位布局
 *
 * Kotlin 的 41 位毫秒 + 5 位 dataCenter + 5 位 node + 12 位 seq 必然超过
 * `Number.MAX_SAFE_INTEGER`：实测 JVM 产出 `2123782952679591936`，而 `2^53 ≈ 9.0e15`。
 * 本仓整条链路（`legacyIdentifier` → SQL 参数 → `CAST(id AS TEXT)` 读回）都用字符串传，
 * PG 的 `bigint` 收字符串没问题；但 `sql.js` 的绑定路径会把 `number` 按 IEEE754 存，
 * 超出 2^53 就静默丢精度 —— 那种 bug 的表现是「插入成功、按 id 查不到」。
 *
 * 所以这里用 **52 位总额**：30 位「自 2020-01-01 起的秒」+ 22 位「同秒内序列」。
 * 最大值 `2^52 - 1 = 4503599627370495`，稳稳落在安全整数内。业务表每秒插入
 * 400 万行不可能，用秒换不丢精度是划算的。
 *
 * **id 的数值形状不是契约**：前端只把它当不透明字符串（`el-tree` 的
 * `node-key`、路由参数），没有任何地方解析它的位域，所以不必与 JVM 的位域对齐。
 */

import { platformError } from '@zjarlin/platform-http/shared'

/** `2020-01-01T00:00:00Z`。30 位秒数从这一刻起算能覆盖到 2054 年。 */
const EPOCH_SECONDS = 1577836800
const MAX_SECOND = 2 ** 30 - 1
const SEQUENCE_BITS = 22
const MAX_SEQUENCE = 2 ** SEQUENCE_BITS - 1
const SEQUENCE_SCALE = 2 ** SEQUENCE_BITS

/**
 * 时序主键生成器。
 *
 * 单调递增（`sort` 相同时 `page` 按 `id ASC` 排，新行 id 比旧行小会让翻页顺序跳）。
 *
 * 时钟回拨（NTP 校时、容器迁移）时**不抛错也不等待**：把「当前秒」夹到
 * `lastSecond`，用序列号继续发号。抛出会让一次校时变成一串 500，等待会让请求卡住；
 * 代价是回拨期间发出的 id 在时间上不严格递增，而序列号保证**不重复**（主键冲突比
 * 排序偏差糟得多）。前端按 `sort` 排序，不依赖 id 的时间语义。
 */
export class LegacyIdGenerator {
  private lastSecond = 0
  private sequence = 0

  /** 生成下一个 id；返回**十进制字符串**，全程不经过 `number` 的精度假设。 */
  next(): string {
    const now = Math.floor(Date.now() / 1000) - EPOCH_SECONDS
    // 回拨夹紧；同时把上限夹在 30 位内（2054 年后会饱和，而不是溢出到 53 位以上）。
    const second = Math.min(Math.max(now, this.lastSecond, 0), MAX_SECOND)
    if (second === this.lastSecond) {
      this.sequence += 1
      if (this.sequence > MAX_SEQUENCE) {
        // 同秒序列用尽：进位到下一秒。真实业务不可能触发（4 百万/秒），
        // 但**不能回绕** —— 回绕会发出重复 id，那是主键冲突。
        this.sequence = 0
        this.lastSecond = Math.min(second + 1, MAX_SECOND)
      }
    } else {
      this.lastSecond = second
      this.sequence = 0
    }
    return String(this.lastSecond * SEQUENCE_SCALE + this.sequence)
  }
}

/**
 * 进程级单例（Kotlin 的 `SnowflakeIdGenerator` 也是 `companion object` 单例）。
 *
 * **已知边界**：多实例部署时两个进程可能在同一秒发出同一个序列号，于是撞主键。
 * Kotlin 用 `dataCenterId` / `nodeId` 区分，TS 侧目前拿不到实例编号。当前 182 上
 * 是单容器部署，不受影响；横向扩容需要给每个实例注入不同的高位段 —— 那是宿主配置项。
 * 记在 `migration-ledger.md`，不在这里假装解决了。
 */
export const legacyIdGenerator = new LegacyIdGenerator()

/**
 * 把请求体里的 `id` 解析成十进制字符串。
 *
 * 与 `legacyIdentifier`（读查询串，入参永远是字符串）的区别只在**来源**：
 *
 * - 字符串：按 bigint 校验后规范化（`"+2"` → `"2"`、`"0002"` → `"2"`）；
 * - 数字：**必须**是安全整数。`{"id": 2123782952679591936}` 经 `JSON.parse`
 *   已是 `2123782952679592000`（丢精度），再转字符串会指向一个不存在的行 ——
 *   报「格式错误」比静默查错行好；
 * - `null` / 缺键：返回 `null`（调用方自己决定是「必填」还是「可选」）。
 *
 * 文案是 `请求参数 <name> 格式错误`。JVM 在这个位置抛的是 Jackson 英文栈
 * （实测 `Cannot deserialize value of type java.lang.Long from String "NULL"`），
 * 归一成中文 400 是本仓既有的有意偏离，台账已记账。
 */
export function legacyBodyId(value: unknown, parameter = 'id'): string | null {
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw platformError('validation', `请求参数 ${parameter} 格式错误`)
    }
    return String(value)
  }
  if (typeof value !== 'string') {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  if (!/^[+-]?\d+$/.test(value)) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  const parsed = BigInt(value)
  if (parsed < -9223372036854775808n || parsed > 9223372036854775807n) {
    throw platformError('validation', `请求参数 ${parameter} 格式错误`)
  }
  return parsed.toString()
}
