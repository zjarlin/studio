import type { Plugin } from '@deepseek-ai/cordis'
import type { Token } from '@zjarlin/cordis-ext/resolver'

/**
 * 宿主真实注册模块交给市场的 Cordis 业务插件。
 *
 * `./di` 的副作用导入仍在宿主注册模块顶部（必须早于 `InversifyUi` 构造），
 * 这里只承载**运行期要 `root.plugin()` 的对象**。市场包因此不需要构建期插件
 * 发现器，也不会知道宿主装了哪些业务包。
 */
export const HOST_CORDIS_PLUGINS: Token<readonly Plugin[]> = Symbol.for('host:cordis-plugins')
