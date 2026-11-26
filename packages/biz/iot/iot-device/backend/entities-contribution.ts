import { Single } from '@zjarlin/cordis-ext/backend'
import { EntityContribution, type EntityDefinition } from '@zjarlin/entity-model/backend'
import { IOT_DEVICE_ENTITIES } from './entities.ts'

/**
 * `iot-device` 的实体贡献（契约与理由见 `iot-assembly` 的同名文件）。
 *
 * 本包 6 张表里 `DeviceCategoryMapping` 是复合主键，ts-grm 的 `model()` 建不出来 ——
 * 跳过它的是 `EXPECTED_UNREGISTERED`，**不是**这里：贡献点交的是「声明」，
 * 建不建得出来由 `splitModelsOfDescriptors()` 判，两件事不该混在登记处。
 */
@Single(EntityContribution)
export class IotDeviceEntityContribution extends EntityContribution {
  readonly id = '@zjarlin/iot-device-ui'
  readonly entities: readonly EntityDefinition[] = IOT_DEVICE_ENTITIES
}
