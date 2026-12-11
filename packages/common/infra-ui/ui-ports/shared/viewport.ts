import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { Ref } from 'vue'

export const HOST_VIEWPORT: Token<HostViewportPort> = Symbol.for('host:viewport')

export interface HostViewportPort {
  mobile: Ref<boolean>
}

/**
 * 窄屏断点（`< md`）：**全仓唯一一处**。
 *
 * 数值必须与 UnoCSS `presetWind3` 的 `md` 断点（768）**逐字互补**：`lt-md:` /
 * `max-md:` 生成的媒体查询就是 `@media (max-width: 767.9px)`。写成 `767px` 会让
 * `767 < w <= 767.9` 这一段出现「CSS 认为不是窄屏、JS 认为是」的分裂结论
 * （分数 DPR、浏览器缩放、Windows 显示缩放都真实存在于这一段）。
 *
 * 为什么住在这里：断点是**宿主视口端口**的一半（谁拥有端口谁拥有它的判据），
 * 而 `@zjarlin/ui-data-view` 的 `Descriptions` 纵向/横向排版也要读同一个判据。布局包与
 * 登录页只能是消费者。字符串与 `frontend/styles/*.css` 的
 * `@media (max-width: 767.9px)` 必须一致，由 `layout/tests/shell/viewport.test.mjs`
 * 对着文件内容断言守着 —— 注释约束不了人，门禁可以。
 *
 * 本文件**零运行期依赖**（只有类型 import）：`shared/` 会被后端半边 import，
 * 在模块求值期就 `import 'vue'` 会让只取一个 token 的后端也拖上 Vue。订阅实现
 * （`createViewportMobile()`）因此放在 `frontend/host/viewport.ts`。
 */
export const MOBILE_MAX_WIDTH = 767.9
export const MOBILE_QUERY = `(max-width: ${MOBILE_MAX_WIDTH}px)`
