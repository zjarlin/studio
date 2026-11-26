/** `./entities` 出口：宿主实体自动发现（约定见 `@zjarlin/entity-model/backend/entities-entry.ts`）。 */
export { SYSTEM_TENANT_ENTITIES as ENTITIES } from './entities.ts'

/**
 * 副作用登记：本包的实体贡献类（{@link SystemTenantEntityContribution}）。
 *
 * 放在这个入口里，是因为它已经是「装了本包」的唯一信号 —— 宿主的
 * `entities.generated.ts` 对每个实体包都会 import 一次本模块。于是
 * `@Single(EntityContribution)` 在容器构造**之前**就进了注册表，
 * `root.di.getAll(EntityContribution)` 自然取得到；不需要宿主再维护一份
 * `import 'xxx/entity-contributions'` 的清单。
 */
import { SystemTenantEntityContribution } from './entities-contribution.ts'

export { SystemTenantEntityContribution }

/** 本包贡献的实体类清单（无容器时的兜底路径，见 `entityContributionsFromProviders`）。 */
export const CONTRIBUTIONS = [SystemTenantEntityContribution] as const
