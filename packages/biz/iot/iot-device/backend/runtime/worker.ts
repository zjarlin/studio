/**
 * IoT 采集与指令执行。选主锁同时保护采集和遗留在途指令的收口，避免两个实例
 * 重复写库、重复向设备下发指令。待命实例会重试接班，仍可用进程本地的会话提供试读。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'
import { ClientRuntime, type ClientRuntimeOptions, type DeviceClient } from '@zjarlin/device-client-ts/backend'
import { createIec104DeviceClient } from '@zjarlin/iec104-ts/backend'
import { createMqttDeviceClient } from '@zjarlin/mqtt-ts/backend'
import { createOpcUaDeviceClient } from '@zjarlin/opcua-ts/backend'
import type { OpcUaCertificateStore } from '@zjarlin/opcua-ts/shared'
import type { PlcHealth } from '@zjarlin/plc4x-ts/shared'
import type { RuntimeDriverSource } from '../../shared/runtime-driver.ts'
import type { WorkerOptions } from '../../shared/worker-options.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { ComputedPointRepository } from '../service/computed-point-repository.ts'
import { ComputedPointService } from '../service/computed-point-service.ts'
import type { DevicePreview } from '../service/telemetry-query-service.ts'
import { CollectionWorker } from './collection-worker.ts'
import { DevicePreviewService } from './device-preview-service.ts'
import { DEFAULT_LEADER_RETRY_MILLIS, LeaderLoop } from './leader.ts'
import { OperationWorker } from './operation-worker.ts'
import type { OperationExecutor } from '../service/operation-execution-service.ts'
import type { EventTypeBrowser } from '../service/event-type-browse-service.ts'
import { pointToPlcTag } from './address-converter.ts'
import { resolvePlcDriver } from '@zjarlin/iot-driver-ui/backend/mapping'
import { startPushIngestion } from './push-ingestion-runtime.ts'
import { RuntimeTelemetryStore } from './telemetry-store.ts'
import {
  DEFAULT_RETENTION_DAYS,
  DEFAULT_RETENTION_SWEEP_INTERVAL_MILLIS,
  startRetention,
} from './retention.ts'

export interface StartWorkerOptions extends WorkerOptions {
  /** 内嵌形态传入 REST 使用的同一个服务；独立形态可用已有 Db 创建。 */
  readonly views?: AssemblyViewService
  /** OPC UA 的证书引用由调用方提供的凭证存储兑现。 */
  readonly certificateStore?: OpcUaCertificateStore
}

/** 迁移期与 Kotlin 共用这个锁键，确保只有一方执行采集和设备指令。 */
export const COLLECTION_LOCK_KEY = 'iot.assembly.runtime'

/** 主进程持有它，退出时先停 worker 再停 HTTP / 关连接。 */
export interface WorkerHandle {
  /**
   * 启动那一刻的角色：`leader` = 已当选并在跑采集；`standby` = 没抢到锁，
   * 正在按重试间隔等接班。
   *
   * 它只描述**启动时**的结论。之后接班不会改它 —— 启动早就结束了，改它只会让
   * 调用方误以为「启动结论还能变」。
   */
  readonly role: 'leader' | 'standby'
  /**
   * 启动时（已当选时）收口为 `INTERRUPTED` 的遗留在途操作条数；`standby` 恒为 0。
   *
   * 从实例**不做**这件事（见文件头），所以它的 0 是「没做过」，不是「做过且为 0」。
   * 这些操作可能已经对设备生效，收口后需人工确认，**不会**自动重试。
   */
  readonly interrupted: number
  /**
   * `interrupted` 的旧字段名，供已有日志与消费方过渡使用；数值同源。
   *
   * @deprecated 新代码使用 {@link interrupted}。
   */
  readonly requeued: number
  /**
   * 「立即读取设备」的真读端口：与采集循环共用同一批 PLC/MQTT 会话。
   * 由主进程绑进容器（`DEVICE_PREVIEW`），避免为一次试读新建连接。
   */
  readonly preview: DevicePreview
  /**
   * 指令立即执行端口：`PUT /thing/properties/:key` 与 `POST /thing/actions/:key`
   * 等的是同一条写/调用在**这个**进程里下发完成。由主进程绑进容器
   * （`OPERATION_EXECUTOR`），调用期解析；端口缺席时 HTTP 侧退化为等轮询。
   *
   * 只有**当前选主任期**里才允许领单。待命实例拿到 HTTP 请求时直接回 `false`，
   * 否则多实例部署下待命进程会抢走 leader 队列里的指令并直接写设备 ——
   * 这正是不选主的实例唯一不能做的那一步。
   */
  readonly operations: OperationExecutor
  /**
   * 事件类型树浏览端口：只读，与采集会话共用连接。
   *
   * 待命实例也可用；浏览不向设备写数据，不参与选主。
   */
  readonly eventTypes: EventTypeBrowser
  /**
   * 试连端口（`/iot/driver/test` 的落点）。
   *
   * 与 `preview` 同一形态、同一理由：`Plc4x` 实例起在 `ClientRuntime` 自己的
   * `Context` 域里，宿主容器里**没有**这个服务，所以 HTTP 侧
   * 「按服务名取 plc」恒为 `undefined`。要试连只能由持实例的这一侧把它交出来。
   *
   * 它**不**共享连接池（`Plc4x.probe()` 每次新建传输并关掉）：试连的对象是
   * 一条尚不存在于装配里的地址，复用会话会让「测通了但用的是上一次的 socket」
   * 成为可能。
   */
  probe(uri: string): Promise<PlcHealth>
  /**
   * 推送接入（MQTT 原始帧）启动时是否拿到 `iot.push-ingestion.runtime` 锁。
   *
   * 与采集 `role` **分开**：两者是两把锁，可以出现「本实例采推送、别实例采集」。
   * 关闭推送接入（`IOT_PUSH_INGESTION_ENABLED=false`）时是 `disabled`。
   */
  readonly pushIngestion: 'leader' | 'standby' | 'disabled'
  /** 幂等：停止循环、释放采集计划与 PLC 连接。 */
  dispose(): Promise<void>
}

/**
 * 在**已有 `Db`** 上启动 worker，不接管连接的所有权（关闭仍由宿主负责）。
 *
 * `views` 缺席时用同一个 `Db` 现造（独立进程）；给了就与宿主共用同一个读侧服务。
 * 进程级信号处理不在这里注册，交给生命周期的拥有者（插件或 standalone 入口）。
 *
 * ## 会话与清理为什么**先于**选主就绪
 *
 * `ClientRuntime` 是纯本地资源（一个 plc4x 实例、一张会话表），
 * 打开它们不会碰数据库、不会轮询设备。所以它们先起：从实例也可能随时接到「立即
 * 读取设备」的请求（`/read` 经 `DEVICE_PREVIEW` 走同一批会话），若等到当选才起，
 * 上线初期的试读就只能退化成读快照。
 *
 * 采集循环与指令领单才属于选主任期：它们会写库，多跑一份就是重复数据。
 *
 * 保留期清理**不选主**：它每条语句独立，删的是已过期分区/行，重复执行只会多一次
 * 空转（Kotlin 侧它也是独立 Starter，没有 `DatabaseLock`）。反过来说，
 * 让它跟着选主走会有一个副作用：从实例期间完全没人清理，而多实例部署恰恰是
 * 「历史攒得最快」的形态。
 */
export async function startWorker(db: Db, options: StartWorkerOptions = {}): Promise<WorkerHandle> {
  const logger = options.logger ?? console
  const views = options.views ?? new AssemblyViewService(db)
  // 采集写库与保留期清理直接吃 `tgm-ext` 的连接原语（参数化 SQL + 事务），
  // 由两个运行时组件自行收窄到各自需要的连接面。
  const store = new RuntimeTelemetryStore(db)
  const retryIntervalMillis = options.collectionRetryDelayMillis ?? DEFAULT_LEADER_RETRY_MILLIS

  let runtime: ClientRuntime | undefined
  let leader: LeaderLoop<number> | undefined
  let push: Awaited<ReturnType<typeof startPushIngestion>> | undefined
  let retention: ReturnType<typeof startRetention> | undefined
  let collection: CollectionWorker | undefined
  let runtimeDriverTimer: ReturnType<typeof setInterval> | undefined
  let refreshingDrivers = false
  try {
    let activeRuntime: ClientRuntime
    const runtimeOptions: ClientRuntimeOptions = {
      addresses: {
        tagOf: (connection, address, direction) => addressTagOf(activeRuntime, connection, address, direction),
      },
      clients: createSubscriptionClients(options.certificateStore),
      ...(options.plcTimeoutMs === undefined ? {} : { plcTimeoutMillis: options.plcTimeoutMs }),
      ...(options.runtimeDrivers === undefined ? {} : { runtimeDrivers: options.runtimeDrivers }),
    }
    activeRuntime = await ClientRuntime.open(runtimeOptions)
    runtime = activeRuntime
    runtimeDriverTimer = startRuntimeDriverRefresh(activeRuntime, options, logger, () => refreshingDrivers, (value) => {
      refreshingDrivers = value
    })
    const activeDevices = activeRuntime.devices
    // 计算点位：定义表 + 状态表的读写都在这两个组件里，与采集视图共用同一个 `Db`。
    // 内嵌形态下 REST 用的 `ComputedPointService` 由容器给出，这里是独立进程形态，
    // 直接按同一个 `views` 现造一份——两个实例操作的是同一批行，语义一致。
    const computed = new ComputedPointService(views, new ComputedPointRepository(db))
    const activeCollection = collection = new CollectionWorker(views, store, activeRuntime, {
      tickIntervalMs: options.collectionTickMs,
      computed,
    })
    const operations = new OperationWorker(views, store, activeRuntime, {
      batchSize: options.operationBatch,
      pollIntervalMs: options.operationPollMs,
    })
    const preview = new DevicePreviewService(activeRuntime)

    const sweepInterval = options.retentionSweepIntervalMillis === undefined
      ? DEFAULT_RETENTION_SWEEP_INTERVAL_MILLIS
      : options.retentionSweepIntervalMillis
    retention = sweepInterval === null
      ? undefined
      : startRetention(db, {
        retentionDays: options.retentionDays ?? DEFAULT_RETENTION_DAYS,
        sweepIntervalMillis: sweepInterval,
        // 失败走 error：它通常意味着权限或表结构问题，运维要能按级别筛出来。
        log: (level, message, detail) => {
          if (level === 'error') logger.error(message, detail)
          else logger.info(message, detail)
        },
      })

    const activeLeader = leader = new LeaderLoop<number>(db, COLLECTION_LOCK_KEY, {
      // 每个任期都做：上个进程遗留的 RUNNING 指令收口为 INTERRUPTED。必须落在锁里，
      // 否则从实例会把在位实例正在下发的指令误标为中断（见文件头）。
      setup: async () => await store.interruptRunning(),
      run: async (interrupted, tenure) => {
        logger.info('IoT worker 已当选，开始采集', {
          database: db.dialect(),
          collectionTickMs: activeCollection.tickIntervalMs,
          operationPollMs: operations.pollIntervalMs,
          retryIntervalMillis,
          ...(interrupted > 0 ? { interrupted } : {}),
        })
        if (interrupted > 0) {
          logger.warn('上次遗留的在途操作已标记为中断，需人工确认设备状态', { count: interrupted })
        }
        let lastCollection = 0
        while (!tenure.stopped) {
          try {
            const now = Date.now()
            if (now - lastCollection >= activeCollection.tickIntervalMs) {
              await activeCollection.tick()
              lastCollection = now
            }
            await operations.tick()
          } catch (error) {
            // 单轮失败不退出：可能是某台 PLC 掉线，下一轮会自己重试。
            logger.error('worker 本轮执行失败', { error: errorMessage(error) })
          }
          await tenure.sleep(Math.min(250, operations.pollIntervalMs))
        }
      },
      retryIntervalMillis,
      onError: (error) => {
        // 走到这里的都是**当选之后**的错误：setup 抛错（比如 requeue 那条 UPDATE
        // 撞上表结构问题）或驱动在 block 里失败。记一条并重试。
        logger.error('采集选主任期异常，稍后重试', { error: errorMessage(error) })
      },
    })
    activeLeader.start()
    // 推送接入与采集**独立选主**：旧 JVM 就是两把锁，且 `IOT_COLLECTION_ENABLED=false`
    // 时推送接入仍运行。锁键不同，所以同一实例可能同时当选，也可能只当选一边。
    if (options.pushIngestionEnabled !== false) {
      push = await startPushIngestion(db, {
        logger,
        devices: activeDevices,
      })
    }
    // `first` 只在**首次结论**上 settle：当选给收口条数，落选给 null。
    // 首次之前的致命错误（例如驱动没实现 tryLock）在这里抛出去，
    // 让配置问题在启动路径上现形，而不是变成一条日志。
    const interrupted = await activeLeader.first
    const role: 'leader' | 'standby' = interrupted === null ? 'standby' : 'leader'
    if (role === 'standby') {
      logger.warn('未取得采集选主锁，本实例待命', {
        lock: COLLECTION_LOCK_KEY,
        database: db.dialect(),
        retryIntervalMillis,
      })
    }

    let disposal: Promise<void> | undefined
    return {
      role,
      interrupted: interrupted ?? 0,
      requeued: interrupted ?? 0,
      pushIngestion: push?.role ?? 'disabled',
      preview,
      // 待命实例不能下发控制指令：选主锁保护的正是「谁在向设备写」。
      // 这里按**当前**任期判断，待命实例接班后同一个端口自然可用。
      operations: {
        executePending: (id: string, deviceNodeId: string) =>
          activeLeader.leads ? operations.executePending(id, deviceNodeId) : Promise.resolve(false),
      },
      eventTypes: {
        browse: async (connection, browseOptions) =>
          await activeDevices.browseEventTypes(connection, browseOptions),
      },
      probe: (uri: string) => activeRuntime.probe(uri),
      dispose() {
        disposal ??= (async () => {
          if (runtimeDriverTimer !== undefined) clearInterval(runtimeDriverTimer)
          runtimeDriverTimer = undefined
          // 先退位再停清理：退位会等在途的一轮收尾（`collection` 的任务在里面被
          // abort），之后才不会再有人拿这条连接写语句。
          await activeLeader.stop()
          await push?.dispose()
          await retention?.dispose()
          await activeCollection.dispose()
          await activeRuntime.dispose()
        })()
        return disposal
      },
    }
  } catch (error) {
    // 走到这里时清理与采集可能已经起了，必须一起停，
    // 否则抛错返回之后仍有一个循环在后台跑。
    if (runtimeDriverTimer !== undefined) clearInterval(runtimeDriverTimer)
    await leader?.stop()
    // 选主已经启动后，采集任务可能先于后面的推送/首次结论失败而长跑。
    // 先停采集再关底层会话，保证任务不再借已关闭的设备和 PLC 继续读写。
    await collection?.dispose()
    await push?.dispose()
    await retention?.dispose()
    await runtime?.dispose()
    throw error
  }
}

/**
 * 运行期驱动定时刷新。
 *
 * 只在宿主给了 loader 时启动：没给 loader 的消费方（独立脚本、测试夹具）保持
 * 「启动快照」语义，行为不会被后台定时器改变。刷新串行执行，上一轮没跑完就跳过
 * 本轮，避免数据库慢时堆叠多个装载任务。
 *
 * 失败**不**清空注册表：数据库暂时不可用、某条源码换版后编译失败，都应保留上一版
 * 可工作的驱动继续采集，同时把失败原因写进日志，等下一轮或人工修复。
 */
function startRuntimeDriverRefresh(
  runtime: ClientRuntime,
  options: StartWorkerOptions,
  logger: NonNullable<WorkerOptions['logger']>,
  isRefreshing: () => boolean,
  setRefreshing: (value: boolean) => void,
): ReturnType<typeof setInterval> | undefined {
  const loader = options.runtimeDriverLoader
  const interval = options.runtimeDriverRefreshMillis ?? 10_000
  if (loader === undefined || interval <= 0) return undefined
  const refresh = async (): Promise<void> => {
    if (isRefreshing()) return
    setRefreshing(true)
    try {
      const sources: readonly RuntimeDriverSource[] = await loader()
      const result = await runtime.syncRuntimeDrivers(sources)
      if (result.added.length > 0 || result.replaced.length > 0 || result.removed.length > 0) {
        logger.info('运行期驱动已同步', {
          added: result.added,
          replaced: result.replaced,
          removed: result.removed,
        })
      }
      if (result.failed.length > 0) {
        logger.warn('有源码驱动未能装载，保留其它驱动继续采集', { failed: result.failed })
      }
    } catch (error) {
      logger.error('运行期驱动刷新失败，保留现有注册表', { error: errorMessage(error) })
    } finally {
      setRefreshing(false)
    }
  }
  return setInterval(() => {
    void refresh()
  }, interval)
}

/**
 * 一问一答协议的点位地址 → `PlcTag`：平台地址语法（`holding:2`、`DB1.DBW0`）到
 * 驱动地址的换算。内置协议走库里的静态换算；运行期源码驱动的自定义
 * `convertAddress()` 优先，它是作者声明的地址语法（见 `runtime-driver-worker.test.ts`）。
 */
function addressTagOf(
  runtime: ClientRuntime,
  connection: { readonly driverId: string; readonly protocolCode: string },
  address: string,
  direction: 'read' | 'write',
): ReturnType<typeof pointToPlcTag> {
  const protocol = resolvePlcDriver(
    connection.driverId,
    connection.protocolCode,
    undefined,
    runtime.protocols(),
  ).protocol
  const driver = runtime.driverOf(protocol)
  if (driver?.convertAddress !== undefined) {
    const converted = driver.convertAddress(address, direction)
    return {
      id: `${direction}:${address}`,
      address: converted.address,
      dataType: converted.dataType,
      length: converted.length,
      ...(converted.dataFormat === undefined ? {} : { dataFormat: converted.dataFormat }),
      access: 'readwrite',
      metadata: { platformAddress: address },
    }
  }
  return pointToPlcTag(
    direction === 'write'
      ? { key: 'point', writeAddress: address }
      : { key: 'point', readAddress: address },
    protocol,
    direction,
  )
}

/** MQTT 与 OPC UA 客户端随 worker 创建，凭证存储只交给 OPC UA。 */
function createSubscriptionClients(certificateStore?: OpcUaCertificateStore): readonly DeviceClient[] {
  return [
    createMqttDeviceClient(),
    createOpcUaDeviceClient(certificateStore),
    createIec104DeviceClient(),
  ]
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
