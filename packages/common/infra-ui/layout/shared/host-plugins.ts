import type { Plugin } from '@deepseek-ai/cordis'
import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 宿主真实注册模块交给布局包的布局插件。
 *
 * 这里不再有构建期虚拟模块：宿主在 `ui/src/host/registrations.ts` 里显式
 * import 每个直接依赖包导出的 `./layout-plugin`，再把这个数组绑进容器。
 * 布局包只认这个 token，不扫描宿主的 `package.json`，也不认识任何具体功能包。
 */
export const HOST_LAYOUT_PLUGINS: Token<readonly Plugin[]> = Symbol.for('host:layout-plugins')
