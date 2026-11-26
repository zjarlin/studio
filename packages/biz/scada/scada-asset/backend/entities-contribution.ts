import { Single } from '@zjarlin/cordis-ext/backend'
import { EntityContribution, type EntityDefinition } from '@zjarlin/entity-model/backend'
import { SCADA_ASSET_ENTITIES } from './entities.ts'

/**
 * `scada-asset` 的实体贡献（契约与理由见 `iot-assembly` 的同名文件）。
 *
 * `IotScadaPageRelease` 是复合主键，由 `EXPECTED_UNREGISTERED` 跳过建模型 ——
 * 本贡献仍然把它交出去，因为「声明有几张表」与「ts-grm 能建几个模型」是两个数。
 */
@Single(EntityContribution)
export class ScadaAssetEntityContribution extends EntityContribution {
  readonly id = '@zjarlin/scada-asset'
  readonly entities: readonly EntityDefinition[] = SCADA_ASSET_ENTITIES
}
