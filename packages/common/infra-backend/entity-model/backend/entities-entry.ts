/**
 * `./entities` 出口：给宿主的**实体自动发现**用。
 *
 * ## 为什么需要这一层，而不是让宿主直接 import 常量名
 *
 * 宿主的 `scripts/bundle-entities.ts` 扫「直接依赖里导出了 `./entities` 的包」，
 * 然后对每个包取一个**统一的导出名** {@link ENTITIES}。若各包各叫一个名字
 * （`SYSTEM_ENTITIES` / `SYSTEM_TENANT_ENTITIES` / `SCADA_ASSET_ENTITIES` /
 * `IOT_ASSEMBLY_ENTITIES` / `IOT_DEVICE_ENTITIES`），生成器就得为每个包写一条
 * 特例 —— 而「加一个实体包」又会退化成改生成器，正是 `bundle-controllers`
 * 当初要消掉的那种手工步骤。
 *
 * 所以约定只有一条：**导出 `./entities` 的包，该模块必须导出 `ENTITIES`**。
 * 包内的旧常量名保持不变（README 与用例都按它们写），这里只做一次别名。
 */
export { SYSTEM_ENTITIES as ENTITIES } from './entities.ts'

/**
 * 副作用登记：本包的实体贡献类（{@link SystemEntityContribution}）。
 *
 * 放在这个入口里，是因为它已经是「装了本包」的唯一信号 —— 宿主的
 * `entities.generated.ts` 对每个实体包都会 import 一次本模块。于是
 * `@Single(EntityContribution)` 在容器构造**之前**就进了注册表，
 * `root.di.getAll(EntityContribution)` 自然取得到；不需要宿主再维护一份
 * `import 'xxx/entity-contributions'` 的清单。
 */
import { SystemEntityContribution } from './entities-contribution.ts'

export { SystemEntityContribution }

/** 本包贡献的实体类清单（无容器时的兜底路径，见 `entityContributionsFromProviders`）。 */
export const CONTRIBUTIONS = [SystemEntityContribution] as const
