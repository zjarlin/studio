/**
 * 本包贡献的 Controller 清单（`@Single(ApiController)` 的登记入口）。
 * 44 条业务端点 + 1 条匿名分享页，全部实现。
 */

import './environment.ts'

export { MemoryController } from './controller/memory-controller.ts'

import { MemoryController } from './controller/memory-controller.ts'

export const CONTROLLERS = [MemoryController]
