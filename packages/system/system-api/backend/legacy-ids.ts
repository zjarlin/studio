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
 * 所以这里用 **52 位总额**，分三段：30 位「自 2020-01-01 起的秒」+ 6 位「实例槽位」
 * + 16 位「同秒内序列」。最大值 `2^52 - 1 = 4503599627370495`，稳稳落在安全整数内。
 *
 * ## 为什么必须有中间那 6 位（2026-12-04 实测到的缺陷）
 *
 * 8 月那版是「30 位秒 + 22 位序列」，纯进程内。两个实例共用同一份 PostgreSQL 时，
 * 各自从序列 0 起算，**同一秒内必然发出同一批 id**。实测（`wt_multi_probe`，
 * 两个 TS 实例对同一个库各发 40 条 `role/create`）：
 *
 * ```
 * resp ('A', 0,   '') = 17      resp ('A', 500, '服务器内部错误') = 23
 * resp ('B', 0,   '') = 23      resp ('B', 500, '服务器内部错误') = 17
 * ```
 *
 * 80 次请求**成功了 40 次**，另外 40 次是 `duplicate key value violates unique
 * constraint`。也就是说「多实例」不是「偶尔撞」，而是**每一秒、每一批都撞**。
 *
 * 修法不是在业务层加重试（那会把一半的插入变成重试，且 sequence 用尽时仍然撞），
 * 而是把「实例身份」挪进 id 本身：启动时向数据库抢一个 **0..63 的槽位**，
 * 抢到几号就用几号发号。抢槽位用 PG 的 advisory lock（`FOR `pg_try_advisory_lock`），
 * 与选主那套同一机制，跨进程、跨语言、进程崩了自动释放。
 *
 * 62 个槽位（0..63 里扣掉 `UNASSIGNED_SLOT` 用的 63）够一个部署用；槽位耗尽时
 * **响亮报错**而不是退回 0 —— 退回 0 就是回到「必然撞号」，而那种失败只在
 * 大表上偶发 500，没人会联想到 id。
 *
 * ## 为什么槽位是 6 位、序列是 16 位
 *
 * 16 位序列 = 65536 个/秒/实例。本仓最大的写入是 Excel 导入（一次性几十万行，
 * 见 `asset-excel.ts`），那是**一个实例**连续插入，每秒 6.5 万已经比库能接的
 * 快得多；而槽位少一位就只能部署 31 个实例，多一位又要吃掉秒或序列的空间。
 *
 * **id 的数值形状不是契约**：前端只把它当不透明字符串（`el-tree` 的
 * `node-key`、路由参数），没有任何地方解析它的位域，所以不必与 JVM 的位域对齐。
 * 加槽位会让新 id 与旧 id 的位域不同 —— 但两边都是「一个 52 位以内的整数」，
 * 排序仍然按时间，没有一处代码依赖「序列号在最低 22 位」。
 */

import { platformError } from '@zjarlin/platform-http-contract/shared'
import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'

/** `2020-01-01T00:00:00Z`。30 位秒数从这一刻起算能覆盖到 2054 年。 */
const EPOCH_SECONDS = 1577836800
const MAX_SECOND = 2 ** 30 - 1
const SEQUENCE_BITS = 16
const MAX_SEQUENCE = 2 ** SEQUENCE_BITS - 1
/** 槽位宽度：0..63。`UNASSIGNED_SLOT` 占掉 63，可用的是 0..62（63 个实例）。 */
export const SLOT_BITS = 6
export const SLOT_COUNT = 2 ** SLOT_BITS
/**
 * 未申请槽位（单实例 / 单机 SQLite / 契约夹具）时用的值。
 *
 * 取 63 而不是 0：0 是一个**可能被真实例抢到**的槽位，而「默认用 0」会让
 * 「忘了申请槽位」的部署与「抢到 0 号」的部署撞号 —— 那正是本缺陷本身。
 * 63 永远不会被 `claimInstanceSlot()` 分配（它只遍历 `0..SLOT_COUNT - 2`）。
 */
export const UNASSIGNED_SLOT = SLOT_COUNT - 1
const SLOT_SCALE = 2 ** SEQUENCE_BITS
/** 秒的权重：`2^(槽位 + 序列)` = 2^22。 */
const SEQUENCE_SCALE = 2 ** (SLOT_BITS + SEQUENCE_BITS)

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
  private slot: number

  /**
   * `slot` 缺省 `UNASSIGNED_SLOT`：单实例、单机 SQLite、契约夹具都是这个形态。
   * 多实例部署由宿主在启动期 `claimInstanceSlot()` 后 `useInstanceSlot()` 换掉。
   *
   * 构造参数而不是 setter-only：**换槽位必须在发第一个号之前**。发过号再换会让
   * 同一秒里两段区间都算「本实例的」，而那一段里的 id 已经落库了 ——
   * 宿主因此只在 `HostGrmCompiletimePlugin` 里设置一次，之后不再动它。
   */
  constructor(slot: number = UNASSIGNED_SLOT) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT) {
      throw new Error(`实例槽位必须是 0..${SLOT_COUNT - 1} 的整数：${slot}`)
    }
    this.slot = slot
  }

  /** 当前槽位。诊断用（宿主日志会打出来，多实例排查时先看这个）。 */
  get instanceSlot(): number {
    return this.slot
  }

  /**
   * 换槽位（宿主在启动期、发出第一个号之前调用一次）。
   *
   * 已经发过号时**抛错**：那一刻进程里已经有一批 id 落库，换槽位只会让「谁该是
   * 哪一段」变得无法推理，而它的症状是「偶发主键冲突」——比启动失败难查得多。
   */
  useInstanceSlot(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT - 1) {
      throw new Error(`实例槽位必须是 0..${SLOT_COUNT - 2} 的整数：${slot}`)
    }
    if (this.lastSecond !== 0 || this.sequence !== 0) {
      throw new Error('发号器已经开始发号，不能再换实例槽位（换槽位必须在启动期）')
    }
    this.slot = slot
  }

  /** 生成下一个 id；返回**十进制字符串**，全程不经过 `number` 的精度假设。 */
  next(): string {
    const now = Math.floor(Date.now() / 1000) - EPOCH_SECONDS
    // 回拨夹紧；同时把上限夹在 30 位内（2054 年后会饱和，而不是溢出到 53 位以上）。
    const second = Math.min(Math.max(now, this.lastSecond, 0), MAX_SECOND)
    if (second === this.lastSecond) {
      this.sequence += 1
      if (this.sequence > MAX_SEQUENCE) {
        // 同秒序列用尽：进位到下一秒。按 16 位序列算是 6.5 万/秒/实例 ——
        // Excel 导入（几十万行一次性插入）真的会撞到，所以这条分支是活的。
        // **不能回绕**：回绕会发出重复 id，那是主键冲突。
        this.sequence = 0
        this.lastSecond = Math.min(second + 1, MAX_SECOND)
      }
    } else {
      this.lastSecond = second
      this.sequence = 0
    }
    // 三段拼装：`秒 * 2^22 + 槽位 * 2^16 + 序列`。
    // 用 `SLOT_SCALE`（= 2^16）而不是把槽位并进秒：并进去会让「同一秒里不同实例」
    // 的 id 交错在秒的各个小区间里，翻页按 id 排序时看起来像乱序。
    return String(this.lastSecond * SEQUENCE_SCALE + this.slot * SLOT_SCALE + this.sequence)
  }
}

/**
 * 进程级单例（Kotlin 的 `SnowflakeIdGenerator` 也是 `companion object` 单例）。
 *
 * 多实例部署时由宿主 `HostGrmCompiletimePlugin` 在启动期 `claimInstanceSlot()`
 * 拿到槽位后 `useInstanceSlot()`。没抢到槽位（单实例 / 单机 SQLite）就用
 * `UNASSIGNED_SLOT`，那时只有一个进程在发号，不会撞。
 *
 * 这条能力原先被记成「已知边界：多实例撞主键，横向扩容需要宿主配置项」。
 * 2026-12-04 实测之后发现它不是「偶发」—— 两个实例共用同一库时**每一秒都在撞**，
 * 80 次创建失败 40 次。见文件头的实测表格。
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

/**
 * 抢占一个实例槽位；抢不到返回 `null`。
 *
 * ## 为什么用 `holdLock` 而不是一张表
 *
 * 槽位表要么加迁移、要么要心跳超时回收，而这两种东西都带「谁来判断这一行是不是
 * 僵尸」的难题。advisory lock 天生是这个语义：**会话活着就占着，会话断了自动释放**，
 * 不需要迁移、不需要心跳时间戳、不需要判断「这一行多久没更新算死了」。
 *
 * 唯一的代价是它只在本进程活着时有效 —— 但那正是「实例身份」的定义。
 *
 * ## 键的形状
 *
 * `instance-slot:<n>` 固定前缀 + 槽位号。前缀进哈希（`hashtextextended`），
 * 与 `iot.assembly.runtime` 那类业务锁天然不重叠。
 *
 * ## 从 0 往上扫，而不是随机
 *
 * 随机会让「哪个实例是 0 号」在重启后变化。槽位号会出现在**每一条 id** 里，
 * 运维看 id 反推「这条是谁写的」时，稳定性比负载均衡重要；而且扫到第一个空位
 * 就停，正常情况下代价是 1 次查询。
 */
export interface SlotLease {
  readonly slot: number
  /** 心跳：数据库端把会话掐掉时返回 `false`（那时锁已经没了，必须重新申请）。 */
  alive(): Promise<boolean>
  release(): Promise<void>
}

/** `holdLock` 需要的最小端口 —— 收窄成 `Pick` 是为了不把 `Db` 拖进 system-api。 */
export interface SlotLockPort {
  holdLock(key: string): Promise<{ alive(): Promise<boolean>; release(): Promise<void> } | null>
}

/** 抢槽位时用的键前缀。 */
export const SLOT_LOCK_KEY_PREFIX = 'instance-slot:'

/**
 * 按 `0..SLOT_COUNT - 2` 顺序抢占（63 不参与，它是 `UNASSIGNED_SLOT`）。
 *
 * 全满时返回 `null` 而不是退到未分配槽位：退回就是回到「必然撞号」，
 * 而那种失败只在并发写入时偶发 500，没人会联想到 id。宿主据此**拒绝启动**。
 */
export async function claimInstanceSlot(port: SlotLockPort): Promise<SlotLease | null> {
  for (let slot = 0; slot < SLOT_COUNT - 1; slot += 1) {
    const hold = await port.holdLock(`${SLOT_LOCK_KEY_PREFIX}${slot}`)
    if (hold !== null) {
      return {
        slot,
        alive: () => hold.alive(),
        release: () => hold.release(),
      }
    }
  }
  return null
}


/** 实例槽位抢占服务；宿主只依赖该端口，不直接调用领域函数。 */
export const INSTANCE_SLOT_CLAIMER: ServiceToken<InstanceSlotClaimer> =
  Symbol.for('zjarlin.system-api.instance-slot-claimer') as ServiceToken<InstanceSlotClaimer>

@Single(INSTANCE_SLOT_CLAIMER)
export class InstanceSlotClaimer {
  claim(port: SlotLockPort): Promise<SlotLease | null> {
    return claimInstanceSlot(port)
  }
}
