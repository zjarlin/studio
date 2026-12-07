/**
 * 组态运行态的读写语义：`GET /runtime`（视图）与 `PUT /runtime`（配置提交）。
 *
 * 与 Kotlin `ScadaRuntimeStore.view()` / `configure()` 逐条对齐。
 * `view()` 最容易在迁移中丢掉的四件事写在这里：
 *
 * 1. **状态五态有判定次序**（`DISABLED` → `WAITING` → `STALE` → `ERROR` → `RUNNING`）；
 * 2. **`latest` 按 `configuration_revision` 过滤**（旧配置的采样不能当新配置的值）；
 * 3. **只有 `VARIABLE` 进 `values`**，且图元被排除在资产集之外；
 * 4. **`DISABLED`/`WAITING`/`STALE` 时值一律置空**（`value: null`，`quality = status`）——
 *    这不是「保守」，它是用户可见的事实：一个停用的采集器显示上次数值会让人以为还在跑。
 *
 * `configure()` 的判定次序（权限 → 区间 → 事务内锁 + 乐观锁）见该方法的注释；
 * `history()` 的判定次序（权限 → 区间 → 形状 → 归属）见该方法的注释；
 * 采样**计算提交**（`due` / `claim`）由采集侧写入，仍未迁，见 `route.ts` 的
 * `SCADA_PAGE_RESERVED`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type HttpContext, visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import type {
  ScadaRuntimeConfiguration,
  ScadaRuntimeView,
  ScadaVariableHistoryPage,
  ScadaVariableReading,
  ScadaVariableSample,
} from '../shared/index.ts'
import { ScadaRuntimeRepository, type RuntimeAsset } from './runtime-repository.ts'

/** 通配权限码（Kotlin `authorize(write = true)` 认的两个码之一）。 */
const WILDCARD_PERMISSION = '*:*'
/** 工程级权限码：能进工程就等于能改本租户的运行配置。 */
const ENGINEERING_PERMISSION = 'scada:engineering:access'

/**
 * 采集周期的上下界（Kotlin `input.intervalMillis !in 1000..3600000`）。
 *
 * 一千毫秒是「一秒钟最多一次采集」的下限：再密下去一轮还没跑完下一轮就该开始，
 * 而租约是按周期算的。一小时是上限：再疏就分不清「没在采」与「采得很慢」。
 */
const MIN_INTERVAL_MILLIS = 1_000
const MAX_INTERVAL_MILLIS = 3_600_000
/** 历史保留天数（Kotlin `input.retentionDays !in 1..365`）。 */
const MIN_RETENTION_DAYS = 1
const MAX_RETENTION_DAYS = 365

/**
 * 判定为 `STALE` 的下限。
 *
 * Kotlin 是 `now - lastRunAt > maxOf(interval * 2, 10000)`：周期 1 秒时两个周期
 * 只有 2 秒，比一次采集往返还短，会稳定误报。10 秒是**下限**而不是上限，
 * 所以这条不能写成 `max(interval * 2, 10000)` 之外的形式。
 */
const STALE_FLOOR_MILLIS = 10_000

/**
 * 历史查询的上界（Kotlin `to - from > 31L * 86400000`）。
 *
 * 31 天而不是 30 天：那个数是 Kotlin 写的 `31L * 86400000`（一个月的宽松上界），
 * 改成 30 天会让「选满一个月零几小时」被拦下，而用户在日历上选的就是一个月。
 */
const MAXIMUM_HISTORY_SPAN_MILLIS = 31 * 86_400_000
/** 页码上界（Kotlin `pageNo !in 1..100000`）：挡住 `pageNo=1e9` 造出的巨大 OFFSET。 */
const MAXIMUM_PAGE_NO = 100_000
/** 每页条数上界（Kotlin `pageSize !in 1..100`）。 */
const MAXIMUM_PAGE_SIZE = 100

/** 状态五态。写成常量而不是字符串字面量散在代码里：判定次序与返回值是同一个决策。 */
const STATUS = {
  disabled: 'DISABLED',
  waiting: 'WAITING',
  stale: 'STALE',
  error: 'ERROR',
  running: 'RUNNING',
} as const

/** 读值一律置空的三种状态。 */
const WITHOUT_VALUES: ReadonlySet<string> = new Set([STATUS.disabled, STATUS.waiting, STATUS.stale])

/**
 * 运行态视图服务。
 *
 * `@Single()` + `@inject(ScadaRuntimeRepository)`，与 {@link ScadaPageService} 同形：
 * 路由层从容器取同一个实例，宿主不手工拼装。
 */
@Single()
export class ScadaRuntimeService {
  constructor(@inject(ScadaRuntimeRepository) private readonly repository: ScadaRuntimeRepository) {}

  /**
   * 运行态视图。
   *
   * `now` 可注入是为了让「`STALE` 的边界」可测 —— 真时钟下这条判据要等十秒，
   * 而它恰好是唯一一条与时间有关的判定。
   */
  async view(context: HttpContext, now: number = Date.now()): Promise<ScadaRuntimeView> {
    // Kotlin `view()` 第一步是 `assets.authorize()`：只要求租户上下文，
    // **不要求工程权限** —— 普通账号要能在画布上看到位号读数。
    const tenantId = requireTenant(context)
    return this.viewOf(tenantId, now)
  }

  /**
   * 配置提交（`PUT /runtime`）。
   *
   * 判定次序**不能换**，四步各自换掉之后的表现都不同：
   *
   * | 步 | 换了会怎样 |
   * | --- | --- |
   * | 1. 权限（`*:*` 或 `scada:engineering:access`） | 普通查看者能停掉整个租户的采集，一次请求让画布全空 |
   * | 2. 区间校验（周期 / 保留天数） | 越界值落库，采集器每轮抛错 → 视图变 `ERROR`，而用户以为自己存成功了 |
   * | 3. 聚合锁 → 建状态行 → 带修订条件的 UPDATE | 两个并发提交都能命中同一个 `revision`，配置互相覆盖 |
   * | 4. 命中行数 ≠ 1 → 409 | 过期提交静默生效（覆盖别人刚保存的周期），用户以为自己的值生效了 |
   *
   * 区间校验在**事务之外**：它是纯入参判定，与库里的状态无关。放进事务会让一条
   * 必然失败的请求先拿一次聚合锁 —— 高峰期会把锁的持有时长放大到无意义的程度。
   *
   * 提交成功后返回**新的**视图（Kotlin `configure()` 结尾是 `return view()`）：
   * 前端提交完立刻要用新的 `revision` 与 `status` 更新面板，让它再发一次 `GET /runtime`
   * 会多一次往返，且中间那一刻采集器可能已经跑过一轮。
   */
  async configure(context: HttpContext, input: ScadaRuntimeConfiguration): Promise<ScadaRuntimeView> {
    authorizeWrite(context)
    const tenantId = requireTenant(context)
    if (
      !Number.isInteger(input.intervalMillis)
      || input.intervalMillis < MIN_INTERVAL_MILLIS
      || input.intervalMillis > MAX_INTERVAL_MILLIS
      || !Number.isInteger(input.retentionDays)
      || input.retentionDays < MIN_RETENTION_DAYS
      || input.retentionDays > MAX_RETENTION_DAYS
    ) {
      throw platformError('validation', '运行周期须为 1 秒至 1 小时，历史保留须为 1 至 365 天')
    }
    const changed = await this.repository.transact(async (session) => {
      await session.lockAggregate(tenantLockKey(tenantId))
      await session.ensureStateRow(tenantId)
      // `expectedRevision.toLongOrNull() ?: -1`：解不出来就当成一个不可能命中的修订，
      // 于是那句 UPDATE 命中 0 行 → 409。**不能**在这里报 400：Kotlin 就是这么写的，
      // 而前端对这两种错误的处置不同（409 → 「重新加载后保存」，400 → 「表单填错了」）。
      return session.configure(tenantId, {
        ...input,
        expectedRevision: longOrNegativeOne(input.expectedRevision),
      })
    })
    if (changed !== 1) {
      throw platformError('conflict', '运行配置已被修改，请重新加载后保存')
    }
    return this.viewOf(tenantId, Date.now())
  }

  /**
   * 变量采样历史（`GET /history`；Kotlin `ScadaRuntimeStore.history()`）。
   *
   * 三条判据的次序照抄，因为它们决定用户看到哪一句：
   *
   * | 次序 | 判据 | 文案 |
   * | --- | --- | --- |
   * | 1 | 权限（只要求租户，`assets.authorize()` 的读那一半） | 403 `运行态需要租户上下文` |
   * | 2 | 时间窗与分页区间 | 400 `历史范围须不超过 31 天，页码与每页 1 至 100 条须有效` |
   * | 3 | `assetId` 形状 → 归属 | 400 `变量标识无效` / 400 `变量不存在或不属于当前租户` |
   *
   * 第 2 与第 3 的**次序不能换**：`?assetId=abc&from=0&to=0` 在 JVM 上回的是范围
   * 那一句（参数先解析、再进 `database.read`），换成「先查归属」会让同一个坏请求
   * 在两端得到不同文案。
   *
   * 第 3 的归属判定是**两条**，不是一条：`assetId` 不是 int64 是「你传的东西不像标识」，
   * 而查不到是「这个位号不在你的租户里」。合成一句会让前端无法区分「改 URL」与
   * 「目录过期」。两者都用 400 而不是 404，同样照抄 Kotlin（`ValidationException`）。
   */
  async history(
    context: HttpContext,
    assetId: string,
    from: string,
    to: string,
    pageNo: number,
    pageSize: number,
  ): Promise<ScadaVariableHistoryPage> {
    const tenantId = requireTenant(context)
    // 两个时间戳用 `BigInt` 判区间而不是 `number`：`?from=9007199254740993` 过
    // `Number` 会被舍成 `…992`，于是「重放大一个月」这种明显的坏请求可能刚好
    // 落在 31 天以内而放行。Kotlin 的对比是 `Long` 算术，这里用 `BigInt` 等价。
    const start = int64OrNull(from)
    const end = int64OrNull(to)
    if (start === null || end === null || !historyRangeValid(BigInt(start), BigInt(end), pageNo, pageSize)) {
      throw platformError('validation', '历史范围须不超过 31 天，页码与每页 1 至 100 条须有效')
    }
    const id = int64OrNull(assetId)
    if (id === null) {
      throw platformError('validation', '变量标识无效')
    }
    // 时间戳在**通过区间判据之后**才降到 number：跨度不超过 31 天意味着 `to - from`
    // 是个小数值，但 `from` 本身仍可能是 1.7e12 —— 那在 2^53 以内，安全。
    // 超出安全整数区间的一定过不了区间判据（跨度早就超 31 天），所以这里不会截断。
    return this.repository.transact(async (session) => {
      if (!await session.variableExists(id, tenantId)) {
        throw platformError('validation', '变量不存在或不属于当前租户')
      }
      return session.historyPage(id, Number(start), Number(end), pageNo, pageSize)
    })
  }

  /**
   * 给定租户，开一次事务算出视图。
   *
   * `view()` 与 `configure()` 共用它：提交成功后要返回**同一个**装配结果，
   * 让两条路径各自抄一遍「读资产 / 读配置 / 读采样」的次序就等于给判定次序
   * 两个落点 —— 而这份文件的全部价值就是「次序只在这一处」。
   */
  private async viewOf(tenantId: string, now: number): Promise<ScadaRuntimeView> {
    return this.repository.transact(async (session) => {
      await session.lockAggregate(tenantLockKey(tenantId))
      const assets = await session.assets(tenantId)
      const settings = await session.settings(tenantId)
      const revision = settings?.revision ?? '0'
      const latest = await session.latest(tenantId, revision)
      return this.assemble(assets, settings, latest, now)
    })
  }

  /**
   * 纯装配：给定「资产 + 配置 + 采样」，算出视图。
   *
   * 抽出来是为了让状态判定的每一档都能用构造数据测，不必等真时钟或真采样。
   * 它**不含任何 IO**，因此判定次序只有这一处。
   */
  assemble(
    assets: readonly RuntimeAsset[],
    settings: { readonly revision: string; readonly enabled: boolean; readonly intervalMillis: number; readonly historyEnabled: boolean; readonly retentionDays: number; readonly lastRunAt?: number; readonly error?: string } | null,
    latest: ReadonlyMap<string, ScadaVariableSample>,
    now: number,
  ): ScadaRuntimeView {
    const enabled = settings?.enabled ?? false
    const intervalMillis = settings?.intervalMillis ?? 1000
    const lastRunAt = settings?.lastRunAt
    const status = statusOf(enabled, lastRunAt, latest.size, intervalMillis, settings?.error, now)
    const variables = assets.filter((asset) => asset.kind === 'VARIABLE')
    const values: ScadaVariableReading[] = variables.map((asset) => {
      const sample = latest.get(asset.id)
      if (WITHOUT_VALUES.has(status) || sample === undefined) {
        // 状态不吃值的时候，`quality` 直接放状态本身 —— Kotlin 就是这么写的，
        // 前端靠它区分「采样失败（BAD）」与「没在跑（DISABLED）」。
        return {
          id: asset.id,
          code: asset.code,
          name: asset.name,
          value: null,
          quality: status,
          ...(sample?.sampledAt === undefined ? {} : { sampledAt: sample.sampledAt }),
          alarm: 'NORMAL',
        }
      }
      // 告警状态在计算提交时判定并持久化；这里**只读**，不在查询时重算 ——
      // 回差要以上一次持久化的状态为基准，重算会得到与提交时不同的结论。
      return {
        id: asset.id,
        code: asset.code,
        name: asset.name,
        value: sample.value,
        quality: sample.quality,
        ...(sample.sampledAt === undefined ? {} : { sampledAt: sample.sampledAt }),
        ...(sample.message === undefined ? {} : { message: sample.message }),
        alarm: sample.alarm,
        ...(sample.alarmLimit === undefined ? {} : { alarmLimit: sample.alarmLimit }),
        ...(sample.alarmLevel === undefined ? {} : { alarmLevel: sample.alarmLevel }),
      }
    })
    return {
      revision: settings?.revision ?? '0',
      enabled,
      intervalMillis,
      historyEnabled: settings?.historyEnabled ?? true,
      retentionDays: settings?.retentionDays ?? 30,
      ...(lastRunAt === undefined ? {} : { lastRunAt }),
      status,
      values,
      errors: settings?.error === undefined ? [] : [settings.error],
    }
  }
}

/**
 * 状态判定的**唯一次序**。
 *
 * 次序本身是语义，改一处就换一种用户可见行为：
 *
 * | 换法 | 后果 |
 * | --- | --- |
 * | `ERROR` 提到 `WAITING` 前 | 配置了错误周期、但从未跑过的租户显示 `ERROR`，而真相是「还没开始」 |
 * | `STALE` 与 `ERROR` 互换 | 停摆且上次带错的采集器显示 `ERROR`（像一次可重试的失败），实际已经彻底不动 |
 * | `enabled` 判到最后 | 关闭的采集器会显示 `WAITING`/`RUNNING`，用户在界面上找不到「为什么没有值」 |
 *
 * `latest.size === 0` 与 `lastRunAt === undefined` 同属 `WAITING`：两者都表示
 * 「还没有一轮可用的结果」，而 `lastRunAt` 有值但 `latest` 空（历史被清过）
 * 时同样不该报 `RUNNING`。
 */
function statusOf(
  enabled: boolean,
  lastRunAt: number | undefined,
  latestCount: number,
  intervalMillis: number,
  error: string | undefined,
  now: number,
): string {
  if (!enabled) return STATUS.disabled
  if (lastRunAt === undefined || latestCount === 0) return STATUS.waiting
  if (now - lastRunAt > Math.max(intervalMillis * 2, STALE_FLOOR_MILLIS)) return STATUS.stale
  if (error !== undefined) return STATUS.error
  return STATUS.running
}

/**
 * `iot.scada:<tenant>` —— 每个租户一把聚合锁。
 *
 * 与 `asset-service.ts` 的同名函数产出一致的键：发布（资产库写侧）与配置提交
 * 锁的是**同一把**租户锁，所以「发布新画面」与「改采集周期」不会交错进行。
 */
function tenantLockKey(tenantId: string): string {
  return `iot.scada:${tenantId}`
}

/**
 * 写侧权限：只有通配码与工程码（Kotlin `ScadaAssetStore.authorize(write = true)`）。
 *
 * 三句话的次序照抄 `asset-service.ts` 的同名函数：
 *
 * 1. 先 `requireTenant()` —— 缺租户是 403「运行态需要租户上下文」；
 * 2. 再取主体 —— **没有主体也是 403**，不是「一个权限都没有」；
 * 3. 最后判两个权限码。
 *
 * 为什么不在本文件里改成「先判主体再判租户」：`asset-service.ts` 与
 * `page-service.ts` 都是这个次序，三处的差别会让同一份坏会话在三条端点上
 * 给三种错误码，而前端按错误码分支。
 */
function authorizeWrite(context: HttpContext): void {
  requireTenant(context)
  const principal = context.principal
  if (principal === undefined || principal === null) {
    throw platformError('authorization')
  }
  const permissions = principal.permissions
  if (
    !permissions.includes(WILDCARD_PERMISSION)
    && !permissions.includes(ENGINEERING_PERMISSION)
  ) {
    throw platformError('authorization', '需要工程权限')
  }
}

/**
 * `from < 0 || to <= from || to - from > 31 天 || pageNo/pageSize 越界` 的等价物。
 *
 * 取出成函数是因为它**只有一处**：`history()` 的 400 文案把这四条判据合成了一句，
 * 而它们各自的边界（31 天、100000 页、每页 100 条）必须在同一个地方可读 ——
 * 散进 `if` 链之后，「31 天是从哪一天算起」这种问题会没人答得上来。
 */
function historyRangeValid(from: bigint, to: bigint, pageNo: number, pageSize: number): boolean {
  const span = to - from
  return from >= 0n
    && span > 0n
    && span <= BigInt(MAXIMUM_HISTORY_SPAN_MILLIS)
    && pageNo >= 1
    && pageNo <= MAXIMUM_PAGE_NO
    && pageSize >= 1
    && pageSize <= MAXIMUM_PAGE_SIZE
}

/**
 * `assetId.toLongOrNull()` —— 解不出来回 `null`（Kotlin 就抛 400 `变量标识无效`）。
 *
 * `BigInt()` 而不是 `Number()`：19 位雪花号过 `number` 会丢精度，于是「查一个
 * 不存在的位号」会静默命中另一行 —— 而这个端点的响应是**别人的采样曲线**。
 *
 * 不 `trim`：Kotlin 的 `toLongOrNull()` 自己 trim，`" 123 "` 是 123，所以这里也 trim。
 * 空串因此回 `null`（不是「换成 0 再查」）。
 */
function int64OrNull(text: string): string | null {
  const trimmed = text.trim()
  if (!/^[+-]?\d+$/.test(trimmed)) {
    return null
  }
  try {
    return BigInt(trimmed).toString()
  } catch {
    return null
  }
}

/**
 * `String.toLongOrNull() ?: -1` 的等价物。
 *
 * 两个细节都不能改成「更严格」：
 *
 * - **不 trim**：Kotlin 的 `String.toLongOrNull()` 自己 `trim`（`" 3 "` 是 3），
 *   所以这里也 trim —— 与 `legacyBodyText()` 的原样保留不冲突，后者是**请求体
 *   解析**（Jackson 的 `String` 反序列化不 trim），这里是**业务判定**。
 * - **非法值给 `-1` 而不是抛**：`-1` 是一个不可能命中的修订（`revision` 有
 *   `CHECK (revision >= 0)`），于是 UPDATE 命中 0 行 → 409。换成 400 会让
 *   「提交了一个坏字符串」与「别人先改了」在监控里混成一类。
 *
 * 用 `BigInt` 而不是 `Number`：19 位修订号过 `number` 会丢精度，而这条判据的失效
 * 方式是「永远相等」（乐观锁静默失效）。超出 `bigint` 范围时 `BigInt()` 会抛，
 * 所以先用正则判形状。
 */
function longOrNegativeOne(text: string): string {
  const trimmed = text.trim()
  if (!/^[+-]?\d+$/.test(trimmed)) {
    return '-1'
  }
  try {
    return BigInt(trimmed).toString()
  } catch {
    return '-1'
  }
}

/**
 * 租户上下文：缺了就是 403。
 *
 * Kotlin `view()` 用的是 `requireNotNull(context.current.visitTenantId)`，
 * 那会抛 `IllegalArgumentException` → 500。这里刻意**不**复刻那个 500：
 * 一个没带租户头的请求是客户端问题，回 500 会让监控把它算成服务端故障。
 * 与 `ScadaPageService` 的同名判据一致（那里 Kotlin 就是 403）。
 */
function requireTenant(context: HttpContext): string {
  const tenantId = visitTenantIdOf(context)
  if (tenantId === null) {
    throw platformError('authorization', '运行态需要租户上下文')
  }
  return tenantId
}
