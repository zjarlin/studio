import type { Context } from '@deepseek-ai/cordis'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import type { Env } from '@zjarlin/config-center/backend/env'
import { PLC_PROBE } from '@zjarlin/iot-driver-ui/backend'
import type { WorkerOptions } from '../../shared/worker-options.ts'
import { AssemblyViewService } from '../service/assembly-view-service.ts'
import { asOpcUaCertificateStore, OpcUaCredentialService } from '../service/opcua-credential-service.ts'
import { OPERATION_EXECUTOR } from '../service/operation-execution-service.ts'
import { EVENT_TYPE_BROWSER } from '../service/event-type-browse-service.ts'
import { DEVICE_PREVIEW } from '../service/telemetry-query-service.ts'
import { DEFAULT_RETENTION_DAYS, DEFAULT_RETENTION_SWEEP_INTERVAL_MILLIS } from './retention.ts'
import { startWorker } from './worker.ts'
import { runtimeWorkerOptionsOf } from './worker-options.ts'

/** 将采集绑定到已有的服务端容器，试读和试连共享同一个 worker。 */
export async function attachWorker(ctx: Context, options: WorkerOptions = {}): Promise<void> {
  const worker = await startWorker(ctx.di.get(GRM_DB), {
    ...options,
    views: ctx.di.get(AssemblyViewService),
    certificateStore: asOpcUaCertificateStore(ctx.di.get(OpcUaCredentialService)),
  })
  ctx.effect(() => () => worker.dispose())
  ctx.di.bindInstance(DEVICE_PREVIEW, worker.preview)
  ctx.di.bindInstance(OPERATION_EXECUTOR, worker.operations)
  ctx.di.bindInstance(EVENT_TYPE_BROWSER, worker.eventTypes)
  ctx.di.bindInstance(PLC_PROBE, { probe: worker.probe })

  const logger = options.logger ?? console
  logger.info('IoT worker 已随主进程启动', {
    role: worker.role,
    interrupted: worker.interrupted,
    pushIngestion: worker.pushIngestion,
    retentionDays: options.retentionDays ?? DEFAULT_RETENTION_DAYS,
    retentionSweepMillis: options.retentionSweepIntervalMillis === undefined
      ? DEFAULT_RETENTION_SWEEP_INTERVAL_MILLIS
      : options.retentionSweepIntervalMillis,
  })
}


/** 宿主采集启动端口；环境键到 worker 参数的映射仍留在采集包内。 */
export const IOT_WORKER_STARTER: ServiceToken<IotWorkerStarter> =
  Symbol.for('zjarlin.iot-device.worker-starter') as ServiceToken<IotWorkerStarter>

@Single(IOT_WORKER_STARTER)
export class IotWorkerStarter {
  async start(ctx: Context, env: Env): Promise<void> {
    const options = await runtimeWorkerOptionsOf(ctx.di.get(GRM_DB), env)
    await attachWorker(ctx, options)
  }
}
