import { Single } from '@zjarlin/cordis-ext/backend'
import { EntityContribution, type EntityDefinition } from '@zjarlin/entity-model/backend'
import { IOT_ASSEMBLY_ENTITIES } from './entities.ts'

/**
 * `iot-assembly` 的实体贡献：把本包的 15 张表交给宿主的 `getAll(EntityContribution)`。
 *
 * 与 `entities-entry.ts` 是两条不同的装载契约，都要留着：
 *
 * - `./entities` 出口（`ENTITIES` 别名）服务**迁移 CLI** 与「纯静态核对」——
 *   那里没有 Cordis 容器，只需要一份数组；
 * - 本类服务**运行时装配**——容器里 `getAll` 得到的就是「装了哪个包」。
 *
 * 两者都读同一个 `IOT_ASSEMBLY_ENTITIES`，所以不存在第二份真相。
 */
@Single(EntityContribution)
export class IotAssemblyEntityContribution extends EntityContribution {
  readonly id = '@zjarlin/iot-assembly-ui'
  readonly entities: readonly EntityDefinition[] = IOT_ASSEMBLY_ENTITIES
}
