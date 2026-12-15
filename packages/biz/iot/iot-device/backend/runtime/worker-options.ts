import type { Db } from '@zjarlin/tgm-ext/backend'
import type { Env } from '@zjarlin/config-center/backend/env'
import { createLogger } from '@zjarlin/config-center/backend/logger'
import { loadEnabledDriverSources } from '@zjarlin/iot-driver-ui/backend/runtime'
import type { WorkerOptions } from '../../shared/worker-options.ts'

/**
 * `Env` → 采集 worker 的启动参数。
 *
 * ## 为什么这段映射住在本包
 *
 * 八个键（`PLC_TIMEOUT_MS`、`WORKER_*`、`IOT_COLLECTION_RETRY_DELAY_MILLIS`、
 * `IOT_RETENTION_DAYS`、`IOT_PUSH_INGESTION_ENABLED`）的 schema 就在
 * `./environment.ts`，`WorkerOptions` 的字段语义也在本包。映射留在宿主时，宿主必须
 * 同时认识「哪些键属于采集」「哪个字段对应哪个键」——那是采集运行时的领域知识，
 * 换一个宿主（独立 worker、桌面壳）就要再抄一份。现在宿主只传 `Env`。
 *
 * ## 为什么默认 `createLogger(env)`
 *
 * 宿主两处调用（内嵌插件、独立 worker）都要同一个日志器；调用方可以显式传一个
 * 不同的（独立进程在 `env.validate()` 之后已经建过一次），所以做成可选参数而不是
 * 让每个调用点各写一遍。
 */
export function workerOptionsOf(env: Env, logger = createLogger(env)): WorkerOptions {
    return {
        logger,
        // 这五项是「可省略的调节项」：schema 里是 optional，缺键返回 undefined，
        // 语义是「交给采集组件自己的缺省」，**不是**宿主默认值。要固定它们就在
        // `.env` / 配置中心里显式给；给错（0 / 负数）仍然当场抛错。
        plcTimeoutMs: env.get('PLC_TIMEOUT_MS'),
        collectionTickMs: env.get('WORKER_COLLECTION_TICK_MS'),
        operationBatch: env.get('WORKER_OPERATION_BATCH'),
        operationPollMs: env.get('WORKER_OPERATION_POLL_MS'),
        collectionRetryDelayMillis: env.get('IOT_COLLECTION_RETRY_DELAY_MILLIS'),
        retentionDays: env.get('IOT_RETENTION_DAYS'),
        retentionSweepIntervalMillis: env.get('IOT_RETENTION_SWEEP_INTERVAL_MILLIS'),
        pushIngestionEnabled: env.get('IOT_PUSH_INGESTION_ENABLED'),
    }
}

/**
 * 给采集 worker 补上运行期源码驱动的**启动快照与刷新端口**。
 *
 * 启动快照必须在启动路径上同步读一次，而不是只给 loader：`startRuntimeDriverRefresh()`
 * 用 `setInterval()` 起第一轮，定时器到点之前 worker 已经可能当选并开始采集；那一段
 * 窗口里自定义协议是「未注册」的，点位会成批判 bad。先读一次，保证启动即与数据库
 * 一致，后续轮询只负责热更新。
 *
 * 严格读取（`loadEnabledDriverSources()`）：一条已启用行声明损坏时 worker 启动
 * 失败，并在消息里带协议名。静默跳过会让「启用着却不在采集」没有任何可见症状。
 */
export async function runtimeWorkerOptionsOf(
    db: Pick<Db, 'connection' | 'client'>,
    env: Env,
    logger = createLogger(env),
): Promise<WorkerOptions> {
    const runtimeDrivers = await loadEnabledDriverSources(db)
    return {
        ...workerOptionsOf(env, logger),
        runtimeDrivers,
        runtimeDriverLoader: () => loadEnabledDriverSources(db),
    }
}
