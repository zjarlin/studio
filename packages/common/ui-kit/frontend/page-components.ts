import type { App } from 'vue'
// 组件一律按显式文件路径默认导入：`@ui-kit/components/<Name>` 只有少数目录带 barrel
// （`Icon/index.ts` 这类），其余目录里只有一个 `<Name>.vue`，写目录名既解析不到文件，
// 也拿不到命名导出 —— Vite 会报 Failed to resolve import，vue-tsc 报 TS2307。
// 应用壳与页面包里的 60 余处导入同样是这个形状，这里保持一致，不另建 barrel。
import Drawer from '@ui-kit/components/drawer/Drawer.vue'
import Auth from '@ui-kit/components/high-level/auth/Auth.vue'
import ContentWrap from '@ui-kit/components/high-level/content-wrap/ContentWrap.vue'
import Dialog from '@ui-kit/components/dialog/Dialog.vue'
import { Icon } from '@ui-kit/components/icon'
import IconSelect from '@ui-kit/components/icon-select/IconSelect.vue'
import Pagination from '@ui-kit/components/pagination/Pagination.vue'
import Tooltip from '@ui-kit/components/tooltip/Tooltip.vue'

/**
 * 把基础组件注册到 Vue 模板。
 *
 * 字典标签 `DictTag` 不在这一批里：它属于字典领域，跟着 `@zjarlin/system-dict-ui`
 * 走（`installDictPageComponents`），装不装字典包由「要不要字典」决定，
 * 不与通用 UI 组件捆绑。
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
    Icon,
    IconSelect,
    Pagination,
    Tooltip
  })) {
    app.component(name, component)
  }
}
