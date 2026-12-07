// 资源目录的公共契约：菜单只是其中一个消费者，动作、接口和后续资源类型都通过扩展点接入。
// 这里只定义「生命周期 + 增量声明」，不包含任何菜单专用逻辑。
import type { AstNode } from '../meta.ts'
import type { PagePackage } from '../page-packages.ts'

/** 一条菜单/目录声明；字段与后端 MenuCatalog 契约保持一致。 */
export interface MenuDeclaration {
  metaId: string
  packageName: string
  name: string
  component: string
  componentName: string
  path: string
  parentMetaId: string | null
  icon: string
  sort: number
  type: number
  /**
   * 侧栏显隐，落库后的**唯一**启用判据（声明侧对应 `v-meta` 的 `hidden`）。
   *
   * `true` = 侧栏菜单；`false` = 详情页（能路由、能授权，只是不进侧栏）。
   *
   * 声明里的这个值只是**建菜单时的默认值**：`menu-extension.ts` 的
   * `fields.hidden !== 'true'` 只在第一次物化时决定初值，之后这行由管理员在
   * 「视图管理 → 导航栏显示」里维护（写的就是同一列）。把它当成运行期唯一开关，
   * 会让表单与列表各写各的 —— `8a4a0033` 删掉表单控件就是这么来的。
   * 历史上这里还有一个与之逐行同值的 `status`，由 `v-meta` 的 `disabled` 写入，
   * 而侧栏只读 `visible` —— 两个字段各自维护，管理员改一个、侧栏看另一个，
   * 于是「打开了却看不见」。那个字段与 `disabled` 一起删掉了
   * （`system_menu.status`，迁移 `20261124.120000`）。
   */
  visible: boolean
  keepAlive: boolean
  permission: string
  /**
   * 这一页渲染在哪个壳里。
   *
   * - `admin`：后台外框（侧栏 + 顶栏 + 页签），绝大多数菜单页；
   * - `mobile`：移动业务壳（现场页），不挂侧栏与页签；
   * - `fullscreen`：整页自渲染，不挂任何壳（大屏驾驶舱这类要独占视口的页面）。
   *
   * 与 {@link mobileScreen} 的区别只是「表达能力」：后者是前者的 `'mobile'` 特例。
   * 两者都**不进数据库**：它们描述「这一页长什么样」，不是管理员可改的展示配置
   * （标题 / 图标 / 排序），落库只会多一份可能与源码不一致的副本。
   */
  layout: MenuLayout
  /** 移动业务壳（现场页）标记；等价于 `layout === 'mobile'`，目录与按钮恒为 false。 */
  mobileScreen: boolean
  /** 移动业务壳底栏开关；true 显示，未声明或 false 隐藏。 */
  mobileFooter?: boolean
}

/** 页面壳的唯一枚举；`v-meta` 的 `layout` 只接受这三个字面量（构建期校验）。 */
export type MenuLayout = 'admin' | 'mobile' | 'fullscreen'

/** 宿主后端消费的菜单目录载荷；扩展数据不进入这个对象。 */
export interface MenuCatalog {
  schemaVersion: 1
  application: string
  packages: string[]
  menus: MenuDeclaration[]
}

/** 构建期完整快照：菜单 + 扩展产出的附加元数据。 */
export interface CatalogSnapshot extends MenuCatalog {
  metadata: Record<string, unknown>
}

/** 扩展拿到的只读构建上下文。 */
export interface CatalogContext {
  root: string
  application: string
  packages: readonly PagePackage[]
  hostViews: readonly string[]
  log(message: string): void
  /**
   * 按绝对路径读一个已扫描过的 .vue 原文；也可以读构建根下的任意文件（带缓存）。
   *
   * 用途是「页面壳」：`<MenuManagement v-meta="{ page: true, … }" />` 这种把锚点放在
   * 子组件上的页面，按钮写在子组件文件里，而那个文件可能根本不在扫描目录（`src/workspace`）。
   * 读不到返回 undefined，由调用方决定是报错还是跳过。
   */
  readSource(absolutePath: string): string | undefined
}

/** 一个待采集的源码文件。 */
export interface CatalogSourceFile {
  /** 绝对路径。 */
  path: string
  /** 相对所属 views 根目录的路径，例如 `system/menu/index.vue`。 */
  relativePath: string
  /** 宿主应用名或页面包名。 */
  packageName: string
  /** 文件原文。 */
  content: string
  /** 模板 AST；文件没有可采集标记时为 undefined。 */
  ast: AstNode | undefined
}

/** 单个扩展对一个文件（或一次生命周期）产出的增量。 */
export interface CatalogContribution {
  menus?: readonly MenuDeclaration[]
  packages?: readonly string[]
  metadata?: Readonly<Record<string, unknown>>
}

/** 扩展写入目录的唯一入口；冲突在 addMenu 内统一处理。 */
export interface CatalogDraft {
  addMenu(menu: MenuDeclaration): void
  addPackage(name: string): void
  addMetadata(key: string, value: unknown): void
  readonly menus: readonly MenuDeclaration[]
  readonly packages: readonly string[]
  readonly metadata: Readonly<Record<string, unknown>>
}

/**
 * 一个资源贡献者，等价于 Spring 里的一个 bean + 若干生命周期回调。
 *
 * 消费方（菜单、动作、接口、字典……）只实现这个接口，不需要改 permission-meta 的采集实现。
 * 同一实例会在一次构建里被复用；需要跨文件状态时在 beforeScan 里重置。
 */
export interface CatalogExtension {
  /** 唯一名字，用于日志与错误定位（等价 Spring bean name）。 */
  name: string
  /** 执行顺序，小的先执行（等价 @Order），默认 0。 */
  order?: number
  /**
   * 声明本扩展提供的能力（等价 Spring 的 @Qualifier / 自动配置条件）。
   * 内置菜单扩展声明 `menu`；消费方注册自己的 `menu` 扩展即可替换默认菜单来源。
   */
  provides?: readonly string[]
  /** 扫描前：准备目录、拉取远端契约、重置内部状态。 */
  beforeScan?(context: CatalogContext): void
  /** 每个源码文件：返回本文件贡献（等价 postProcessAfterInitialization）。 */
  scanFile?(file: CatalogSourceFile, context: CatalogContext): CatalogContribution | void
  /** 全部文件扫描完：跨文件合并、冲突校验。 */
  afterScan?(draft: CatalogDraft, context: CatalogContext): void
  /** 生成最终快照前：裁剪、补全或改写（等价 postProcessBeforeInitialization）。 */
  transform?(draft: CatalogDraft, context: CatalogContext): void
  /** 写盘/生成虚拟模块前。 */
  beforeEmit?(snapshot: CatalogSnapshot, context: CatalogContext): void
  /** 写盘完成后。 */
  afterEmit?(snapshot: CatalogSnapshot, context: CatalogContext): void
}
