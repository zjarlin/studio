/**
 * 协议接入配置只读校验的**兼容入口**。
 *
 * 判定逻辑（schema 选择、逐条收集、数字 token 原文）住在驱动包
 * `@zjarlin/iot-driver-ui/backend` 的 `config-validation.ts`，因为同一份判据同时服务
 * 两条端点：
 *
 * - `POST /iot/driver/config/validate`（驱动面板，Kotlin `DriverController`）；
 * - `POST /iot/ingestion/config/validate`（接入面板，Kotlin `ThingModelIngestionController`）。
 *
 * 两边的 Kotlin 实现都是同一个 `DriverConfigValidator.validate()`，把它复制成两份
 * 只会让「驱动面板说通过、接入面板说失败」这种分叉慢慢长出来。
 *
 * ## 为什么这里只做纯再导出
 *
 * `iot-device` 已有四处按旧名字引用（控制器注入、写侧 `CapabilityBindingRule`、
 * `backend/index.ts` 的公开出口、本包用例）。旧名在这里一次性映射到驱动包的同名
 * 符号，改动面收在一个文件里。
 *
 * **不要**在这里包一层子类或再实现一次：`@Single()` 登记的是类本身，包一层会让
 * 容器里出现第二个实例（两个实例本身也无害，但「为什么有两份」迟早有人去统一，
 * 而统一的过程最容易把判据改歪）。
 */
export {
  // 服务类以别名导出；`@Single()` 登记的是同一个类，容器里只有一个实例。
  DriverConfigValidationService as IngestionConfigValidationService,
  driverConfigValidationInputOf as ingestionConfigValidationInputOf,
  validateDriverConfig as validateIngestionConfig,
} from '@zjarlin/iot-driver-ui/backend'
export type {
  DriverConfigValidationInput as IngestionConfigValidationInput,
  DriverConfigValidationResult as IngestionConfigValidationResult,
} from '@zjarlin/iot-driver-ui/backend'
