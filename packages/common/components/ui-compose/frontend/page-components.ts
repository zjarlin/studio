import type { App } from 'vue'
// 组件一律从各功能包的公开入口默认导入
// （`Icon/index.ts` 这类），其余目录里只有一个 `<Name>.vue`，写目录名既解析不到文件，
// 也拿不到命名导出 —— Vite 会报 Failed to resolve import，vue-tsc 报 TS2307。
// 应用壳与页面包里的 60 余处导入同样是这个形状，这里保持一致，不另建 barrel。
import Drawer from '@zjarlin/ui-overlay/drawer'
import Auth from './components/high-level/auth/Auth.vue'
import ContentWrap from './components/high-level/content-wrap/ContentWrap.vue'
import Dialog from '@zjarlin/ui-overlay/dialog'
import { Icon } from '@zjarlin/ui-icon/icon'
import IconSelect from '@zjarlin/ui-icon/icon-select'
import Pagination from '@zjarlin/ui-data-view/pagination'
import Tooltip from '@zjarlin/ui-overlay/tooltip'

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
