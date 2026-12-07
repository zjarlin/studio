/** IoT 概览对外贡献的 Controller；宿主生成物按 `./controllers` 出口自动装载。 */
export { DashboardService, OverviewController } from './controller/overview-controller.ts'

import { OverviewController } from './controller/overview-controller.ts'

/** 与 `iot-device` 等包同形：运行时装载和契约检查共用这份清单。 */
export const CONTROLLERS = [OverviewController]
