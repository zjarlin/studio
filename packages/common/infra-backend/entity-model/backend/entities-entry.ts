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
