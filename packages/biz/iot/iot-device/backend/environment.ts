import { z } from 'zod'
import {
  EnvironmentBooleanSchema,
  EnvironmentPositiveIntegerSchema,
  registerEnvironment,
} from '@zjarlin/config-center/shared/config'

/**
 * `@zjarlin/iot-device-ui` 自己的环境键：采集 worker 的开关、保留策略与调节项。
 *
 * 这些键是**采集运行时的知识**（保留多久、多久扫一次、批多大），宿主只是把它们
 * 从 `Env` 里读出来交给 worker；把它们登记在 config-center 会让平台包替 IoT 决定
 * 「什么是合法值」。登记在这里则「装包 = 注册键」，宿主不维护包名清单。
 *
 * 必填 / 可选的判据：部署必须表态的（开不开采集、保留多少天）必填；采集组件自己
 * 有合理缺省、且不同现场要调的（批大小、轮询间隔）用 `.optional()` —— 缺省语义是
 * 「交给采集组件的缺省」，不是宿主替部署编一个值。
 */
export const IotDeviceEnvironmentSchema = z.object({
  IOT_WORKER_ENABLED: EnvironmentBooleanSchema,
  IOT_PUSH_INGESTION_ENABLED: EnvironmentBooleanSchema,
  IOT_RETENTION_DAYS: EnvironmentPositiveIntegerSchema,
  IOT_RETENTION_SWEEP_INTERVAL_MILLIS: EnvironmentPositiveIntegerSchema,

  PLC_TIMEOUT_MS: EnvironmentPositiveIntegerSchema.optional(),
  WORKER_COLLECTION_TICK_MS: EnvironmentPositiveIntegerSchema.optional(),
  WORKER_OPERATION_BATCH: EnvironmentPositiveIntegerSchema.optional(),
  WORKER_OPERATION_POLL_MS: EnvironmentPositiveIntegerSchema.optional(),
  IOT_COLLECTION_RETRY_DELAY_MILLIS: EnvironmentPositiveIntegerSchema.optional(),
})

registerEnvironment('@zjarlin/iot-device-ui', IotDeviceEnvironmentSchema)

declare module '@zjarlin/config-center/shared/registration' {
  interface EnvironmentRegistry {
    readonly '@zjarlin/iot-device-ui': typeof IotDeviceEnvironmentSchema
  }
}
