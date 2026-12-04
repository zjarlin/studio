import { Single } from '@zjarlin/cordis-ext/backend'
import { EntityContribution, type EntityDefinition } from '@zjarlin/entity-model/backend'
import { IOT_ASSEMBLY_ENTITIES } from './assembly-entities.ts'
import { IOT_DEVICE_ENTITIES } from './entities.ts'

export const IOT_ENTITIES = [...IOT_ASSEMBLY_ENTITIES, ...IOT_DEVICE_ENTITIES] as const

/** 产品、设备和装配的实体一起向宿主登记；复合主键表的取舍由描述符到模型的投影决定。 */
@Single(EntityContribution)
export class IotDeviceEntityContribution extends EntityContribution {
  readonly id = '@zjarlin/iot-device-ui'
  readonly entities: readonly EntityDefinition[] = IOT_ENTITIES
}
