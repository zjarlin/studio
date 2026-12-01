/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 *
 * 宿主对这个子路径做**副作用 import**，见 `backend-ts/scripts/bundle-controllers.ts`：
 * 「装一个包 = 全部 Controller 自动挂上」的右半边就是这一行副作用 import。
 *
 * ## 为什么只有一条前缀
 *
 * `/iot/driver` 是驱动域唯一的 HTTP 面：目录、能力清单、试连、协议匹配。
 * 驱动**绑定**（`/iot/driver-binding`）、点位绑定（`/iot/thing-binding`）、
 * 接入面板（`/iot/ingestion`）都在装配包 —— 它们要读装配、要写两张绑定表，
 * 那是装配域的职责，驱动包不认识 `iot_driver_binding`。
 *
 * 驱动**插件**（`/iot/plugin-config`）当前**不注册**：Kotlin 那张 `iot_plugin_config`
 * 表在任何迁移里都不存在（`grep -rn iot_plugin_config` 全仓零命中），而 TS 侧驱动是
 * 进程内类、没有 jar 可上传。注册一组「返回假成功」的端点比 404 更糟 —— 页面会显示
 * 「上传成功/重载成功」，而实际什么都没做。这条差距登记在
 * `docs/features/ts-backend-migration/migration-ledger.md`。
 */
export { DriverController } from './controller/driver-controller.ts'

import { DriverController } from './controller/driver-controller.ts'

/**
 * 本包贡献的 Controller 的**运行时数组**。
 *
 * 导出它而不是只写副作用 import，是为了让宿主的用例能真的把所有类都求值一遍
 * （`typeof X === 'function'`）。只有 `export { X } from …` 时，「类名写错」
 * 与「文件被挪走」要到**生成物被 import 那一刻**才炸，而生成物是副作用 import，
 * 报错时机与真实原因之间隔着一层。
 *
 * 顺序不影响装载（`getAll` 的顺序由模块求值顺序决定，`routeAppsOf` 也不依赖它）。
 */
export const CONTROLLERS = [DriverController]
