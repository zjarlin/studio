/**
 * 路由 `meta` 的字段表 —— 唯一事实源。
 *
 * vue-router 自带的 `RouteMeta` 是 `Record<string | number | symbol, unknown>`，
 * 所以在 `meta: { | }` 里敲键时编辑器**给不出任何补全**，写错也不报错。
 * 这里把宿主真正解释的字段补上名字与注释，补全（Cmd+Space / 已绑的 Cmd+Alt+O）与
 * 悬停（Cmd+K Cmd+I）才有内容。
 *
 * 只登记「有代码在读」的字段。新增字段时，注释里的「读：」必须写明谁在消费它，
 * 否则删掉读取方后这里会变成一份骗人的文档。
 *
 * 引入方式：宿主 `tsconfig.json` 的 `include` 要带上本文件。
 * 这是纯类型增强，编译后不产生任何运行时代码。
 */
declare module 'vue-router' {
  interface RouteMeta {
    /**
     * 公开页面：不挂登录后的会话壳，也不做登录拦截。移动业务布局本身不表示公开。
     * 读：`ui/src/App.vue`（`RouterView v-if="route.meta.public"`）、
     * `ui/src/host/routing/index.ts` 的 `beforeEach`。
     */
    public?: boolean
    /**
     * 不进页签栏。**侧栏菜单不看这个字段** —— 侧栏由菜单记录（`MenuRecord.visible`）算出来，
     * 这里只管页签。配 `showTab: true` 可让 hidden 页面仍然开页签。
     * 读：`@zjarlin/layout` 的 `usePageTabs` 里 `route.meta.hidden && !route.meta.showTab` 守卫。
     */
    hidden?: boolean
    /**
     * 侧栏/页签标题的 **i18n 键**（不是文案本身，例如 `'account.login'`）。
     * 读：`@zjarlin/layout` 的 `useLayoutSession`、`usePageTabs`、
     * `ui/src/host/routing/index.ts` 的 `homePage`。
     */
    titleKey?: string
    /**
     * 页签图标名（Iconify 名；缺省时 `usePageTabs` 回落成 `'page'`）。
     * 读：`@zjarlin/layout` 的 `usePageTabs`、`ui/src/host/routing/index.ts` 的 `homePage`。
     */
    icon?: string
    /**
     * 页面被标了 `hidden` 时，仍允许出现在页签栏（与 `hidden` 成对使用）。
     * 读：`@zjarlin/layout` 的 `usePageTabs` 里 `route.meta.hidden && !route.meta.showTab` 守卫。
     */
    showTab?: boolean
    /**
     * 参与 KeepAlive 缓存身份的 query 键（典型场景：详情页 `['id']`）。
     * 页面侧等价写法：`defineOptions({ cacheQueryKeys: ['id'] })`。
     * 读：`@zjarlin/layout` 页面页签实现里的 `cacheQueryKeysOf(route.meta, component)`。
     */
    cacheQuery?: string[]
    /**
     * 菜单 `keepAlive === false` 的落点（来源是页面的 `defineOptions({ keepAlive: false })`）。
     *
     * **布局不读这个字段**：`@zjarlin/layout` 的 `AdminLayout` 走 `isCacheablePage()`，两条判据
     * 各自服务一类页面 —— 菜单装配算出的 `getNoCachePaths()` 集合（菜单页，值是后台「缓存状态」
     * 那一列）与组件 meta 的 `keepAlive`（不进菜单的独立页面），合成规则是「任一为 false 即不缓存」。
     * 这里只是把菜单字段原样带到路由对象上，改它不会关缓存。
     */
    noCache?: boolean
    /**
     * 移动业务壳（现场页）：`true` 时整页渲染在 `MobileLayout` 里，不挂侧栏、页签与后台外框。
     *
     * `layout: 'mobile'` 的旧写法，两者等价；路由装配时会把旧写法归一到 `layout`。
     * 来源是页面自己的 `defineOptions({ layout: 'mobile' })`（构建期采集），**不是**数据库菜单行：
     * 它描述「这一页长什么样」，与管理员可改的展示配置（标题 / 图标 / 排序）不同源。
     * 读：宿主 `ui/src/App.vue` 的 `shellOf`（仅作为 `layout` 缺省时的兜底）。
     */
    mobileScreen?: boolean
    /**
     * 这一页渲染在哪个壳里 —— **选壳的唯一判据**。
     *
     * - `admin`：后台外框（侧栏 + 顶栏 + 页签），绝大多数菜单页，也是缺省值；
     * - `mobile`：移动业务壳（现场页），不挂侧栏与页签；
     * - `fullscreen`：整页自渲染，不挂任何壳（大屏驾驶舱这类要独占视口的页面）。
     *
     * 来源是页面 `.vue` 的 `defineOptions({ layout: '…' })`（构建期采集进 `virtual:page-catalog`），
     * **不是**数据库菜单行。菜单路由是运行期按数据库行动态挂载的，而 `ComponentPage` 把组件包进了
     * `defineAsyncComponent`（外层读不到选项），所以构建期采集的这份声明才是权威。
     * 读：宿主 `ui/src/App.vue` 的 `shellOf`。
     */
    layout?: 'admin' | 'mobile' | 'fullscreen'
    /**
     * 是否渲染移动业务壳底栏；仅 true 显示默认 Vant Tabbar 或注册型底栏，未声明与 false 均隐藏。
     * 来源是页面自己的 `defineOptions({ mobileFooter: true })`。
     * 读：`@zjarlin/layout` 的 `MobileLayout.vue`。
     */
    mobileFooter?: boolean
    /**
     * 该路由实际挂载的组件名（与构建产物 `virtual:page-catalog` 的 key 一致）。
     * 跨页面跳转只认「同一组件 + 末段页面标识」的真实已注册路由，不按约定路径拼接。
     * 读：`biz/scada/scada-runtime/frontend/published-pages/PublishedPage.vue`（发布页跨图纸导航）。
     */
    pageComponent?: string
    /** 运行期资源编码；动态 Avue 页面由 `RuntimeResourcePage`（`resource/index`）读取。 */
    runtimeResource?: string
  }
}

export {}
