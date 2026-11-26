import { Single } from '@zjarlin/cordis-ext/backend'
import { EntityContribution } from './contribution.ts'
import type { EntityDefinition } from './define.ts'
import { SYSTEM_ENTITIES } from './entities.ts'

/**
 * 系统域的实体贡献：`lib/system/{foundation,user}` 的那批表。
 *
 * 与另外四个包（`iot-assembly` / `iot-device` / `scada-asset` / `system-tenant`）
 * 的 `entities-contribution.ts` 逐行对应 —— 这是**这条契约唯一的写法**，不另创形态。
 *
 * 唯一的差别是本类与 `EntityContribution` 同包：`EntityContribution` 刻意不依赖
 * `cordis-ext`（见它的文件头），所以 `@Single` 在这里从 cordis-ext 取。
 */
@Single(EntityContribution)
export class SystemEntityContribution extends EntityContribution {
  readonly id = '@zjarlin/entity-model'
  readonly entities: readonly EntityDefinition[] = SYSTEM_ENTITIES
}
