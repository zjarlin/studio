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
 * 旧的 `/iot/plugin-config` 驱动插件管理面已退役：Kotlin 那张 `iot_plugin_config`
 * 表在任何迁移里都不存在，TS 驱动是进程内 `PlcDriver`、由 `plc.register()` 进注册表，
 * 没有 jar 可上传。页面与客户端适配器已删除，对应菜单行由
 * `V20270115_120000__retire_iot_driver_plugin_menus.sql` 回收。
 */
export { DriverController } from './controller/driver-controller.ts'
export { RuntimeDriverController } from './controller/runtime-driver-controller.ts'

import { DriverController } from './controller/driver-controller.ts'
import { RuntimeDriverController } from './controller/runtime-driver-controller.ts'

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
export const CONTROLLERS = [DriverController, RuntimeDriverController]

// 驱动域也向设备域 Controller 提供 `DriverHostPort`；从本入口单独装载本包时
// provider 必须自足，不能依赖设备域服务的传递 import。
import './host-port.ts'
