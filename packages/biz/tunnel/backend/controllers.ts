/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 * 三条只读端点：overview / list / health。
 */

import './environment.ts'

export { TunnelController } from './controller/tunnel-controller.ts'

import { TunnelController } from './controller/tunnel-controller.ts'

export const CONTROLLERS = [TunnelController]
