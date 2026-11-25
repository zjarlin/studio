import type { App } from 'vue'
// 组件一律按显式文件路径默认导入：`@ui-kit/components/<Name>` 只有少数目录带 barrel
// （`Icon/index.ts` 这类），其余目录里只有一个 `<Name>.vue`，写目录名既解析不到文件，
// 也拿不到命名导出 —— Vite 会报 Failed to resolve import，vue-tsc 报 TS2307。
// 应用壳与页面包里的 60 余处导入同样是这个形状，这里保持一致，不另建 barrel。
import Drawer from '@ui-kit/components/Drawer/Drawer.vue'
import Auth from '@ui-kit/components/high-level/Auth/Auth.vue'
import ContentWrap from '@ui-kit/components/high-level/ContentWrap/ContentWrap.vue'
import Dialog from '@ui-kit/components/Dialog/Dialog.vue'
import DictTag from '@ui-kit/components/DictTag/DictTag.vue'
import { Icon } from '@ui-kit/components/Icon'
import IconSelect from '@ui-kit/components/IconSelect/IconSelect.vue'
import Pagination from '@ui-kit/components/Pagination/Pagination.vue'
import Tooltip from '@ui-kit/components/Tooltip/Tooltip.vue'

/**
 * 把基础组件注册到 Vue 模板。
 *
 * 只影响「模板里直接写 `<Icon>` / `<DictTag>`」这一种用法；页面脚本里需要这些组件时
 * 一律 `import` 本包的真实实现（与其余 60 处同类导入一致）。
 * 这里是 `app.component()` 注册，不是服务注册 —— 不需要也不应该再进容器。
 */
export function installPageComponents(app: App): void {
  for (const [name, component] of Object.entries({
    Auth,
    ContentWrap,
    Dialog,
    Drawer,
    DictTag,
    Icon,
    IconSelect,
    Pagination,
    Tooltip
  })) {
    app.component(name, component)
  }
}
