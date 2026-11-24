/**
 * 组态运行态视图的读取语义。
 *
 * 与 Kotlin `ScadaRuntimeStore.view()`（`ScadaRuntimeStore.kt` 45–92 行）逐条对齐。
 * 最容易在迁移中丢掉的四件事写在这里：
 *
 * 1. **状态五态有判定次序**（`DISABLED` → `WAITING` → `STALE` → `ERROR` → `RUNNING`）；
 * 2. **`latest` 按 `configuration_revision` 过滤**（旧配置的采样不能当新配置的值）；
 * 3. **只有 `VARIABLE` 进 `values`**，且图元被排除在资产集之外；
 * 4. **`DISABLED`/`WAITING`/`STALE` 时值一律置空**（`value: null`，`quality = status`）——
 *    这不是「保守」，它是用户可见的事实：一个停用的采集器显示上次数值会让人以为还在跑。
 *
 * 写侧（`configure` / 采样计算提交 / 历史查询）未迁，见 `route.ts` 的 `RESERVED`。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, type CallContext, visitTenantIdOf } from '@zjarlin/platform-http/shared'
import type {
  ScadaRuntimeView,
  ScadaVariableReading,
  ScadaVariableSample,
} from '../shared/index.ts'
import { ScadaRuntimeRepository, type RuntimeAsset } from './runtime-repository.ts'

/**
 * 判定为 `STALE` 的下限。
 *
 * Kotlin 是 `now - lastRunAt > maxOf(interval * 2, 10000)`：周期 1 秒时两个周期
 * 只有 2 秒，比一次采集往返还短，会稳定误报。10 秒是**下限**而不是上限，
 * 所以这条不能写成 `max(interval * 2, 10000)` 之外的形式。
 */
const STALE_FLOOR_MILLIS = 10_000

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
  async view(context: CallContext, now: number = Date.now()): Promise<ScadaRuntimeView> {
    // Kotlin `view()` 第一步是 `assets.authorize()`：只要求租户上下文，
    // **不要求工程权限** —— 普通账号要能在画布上看到位号读数。
    const tenantId = requireTenant(context)
    return this.repository.readSnapshot(async (session) => {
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
 * 租户上下文：缺了就是 403。
 *
 * Kotlin `view()` 用的是 `requireNotNull(context.current.visitTenantId)`，
 * 那会抛 `IllegalArgumentException` → 500。这里刻意**不**复刻那个 500：
 * 一个没带租户头的请求是客户端问题，回 500 会让监控把它算成服务端故障。
 * 与 `ScadaPageService` 的同名判据一致（那里 Kotlin 就是 403）。
 */
function requireTenant(context: CallContext): number {
  const tenantId = visitTenantIdOf(context)
  if (tenantId === null) {
    throw platformError('authorization', '运行态需要租户上下文')
  }
  return tenantId
}
