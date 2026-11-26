import { Single } from '@zjarlin/cordis-ext/backend'
import { EntityContribution, type EntityDefinition } from '@zjarlin/entity-model/backend'
import { SYSTEM_TENANT_ENTITIES } from './entities.ts'

/** `system-tenant` 的实体贡献（契约与理由见 `iot-assembly` 的同名文件）。 */
@Single(EntityContribution)
export class SystemTenantEntityContribution extends EntityContribution {
  readonly id = '@zjarlin/system-tenant-ui'
  readonly entities: readonly EntityDefinition[] = SYSTEM_TENANT_ENTITIES
}
