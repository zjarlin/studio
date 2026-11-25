import type { Container } from '../backend/container.ts'
import { createDiContainer } from '../backend/container.ts'
import { decoratedProviderModule } from '../backend/index.ts'

/**
 * 创建一个只收集已显式 import 的装饰器 provider 的容器（需要 Cordis 侧装饰器运行时）。
 *
 * 它**不**安装解析器：真正的宿主必须由 `InversifyBridge`（Cordis）或
 * `createVueDiPlugin` 安装，这样卸载语义仍由 Fiber / Vue 应用生命周期管理。
 *
 * 无 Cordis 宿主（独立预览、截图夹具、验收脚本、页面图元沙箱）要的「容器 + 已装好的解析器」
 * 从窄入口 `@zjarlin/cordis-ext/container` 的 `createHostContainer()` 取，不要在这里再导出一遍：
 * 同一个能力两条导入路径，调用点迟早各走一条。
 */
export function createDecoratedContainer(): Container {
  const container = createDiContainer()
  container.load(decoratedProviderModule())
  return container
}
