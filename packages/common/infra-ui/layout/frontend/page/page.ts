import { defineAsyncComponent, defineComponent, h, onBeforeUnmount, onMounted, ref, type Component } from 'vue'
import { Contribution } from '@zjarlin/cordis-ext/frontend'

export type PageKind = 'component' | 'metadata' | 'canvas'

/**
 * 页面形状：**组件自己的事**，由同文件 `defineOptions({ … })` 声明，采集期写进这份 meta。
 *
 * 放在这里而不是只放 `v-meta`，是因为路由装配、壳选择、KeepAlive 判定都要读它：
 * 组件包在 `defineAsyncComponent` 里之后，外层的 `layout` / `mobileFooter` 选项就读不到了，
 * 所以由 `ComponentPage` 把构建期声明一并带上，下游只认这一份。
 */
export interface PageMeta {
  readonly component?: string
  /** 这一页渲染在哪个壳：`admin` | `mobile` | `fullscreen`。缺省 `admin`。 */
  readonly layout?: string
  /** `layout: 'mobile'` 的旧写法，等价。 */
  readonly mobileScreen?: boolean
  /** 移动壳底栏开关；`true` 才显示。 */
  readonly mobileFooter?: boolean
  /** `false` = 不参与 KeepAlive 缓存。缺省缓存。 */
  readonly keepAlive?: boolean
  readonly [key: string]: unknown
}

export interface PageContext {
  readonly params: Readonly<Record<string, unknown>>
  readonly query: Readonly<Record<string, unknown>>
  readonly signal: AbortSignal
}

export interface PageView {
  readonly kind: PageKind
  readonly component: Component
  readonly props?: Readonly<Record<string, unknown>>
}

/**
 * 页面扩展点：**一个 token 就是全部页面**。
 *
 * 继承 `Contribution` 而不是自己声明一个「页面注册表」：页面和顶栏按钮、设置页签、
 * 详情面板是同一件事 —— 往一个多绑定 token 里追加一项。于是三类页面（组件页、
 * 元数据页、画布页）、宿主构建期 catalog、运行期低代码页走的是同一条注册路径
 * （`@Single(Page)` 或 `ctx.di.contribute(Page, …)`），读的也是同一个 `getAll(Page)`。
 *
 * `id` 默认取 `key`：页面身份本来就由它决定，`resolvePage()` 也按它查。
 * 子类不要重写 `id` —— 一旦与 `key` 分叉，`contribute()` 的去重与 `resolvePage()`
 * 的查找就各自认得不同的身份，症状是「页面装上了但解析不到」。
 */
export abstract class Page extends Contribution {
  abstract readonly key: string
  abstract readonly kind: PageKind
  abstract readonly meta: PageMeta

  /** 贡献点身份 = 页面身份。子类不需要（也不该）再写一次。 */
  override get id(): string {
    return this.key
  }

  /**
   * 解析页面的最终 Vue 视图。
   *
   * 组件页直接返回页面组件；元数据页和画布页返回统一的渲染器与 payload。
   * 路由、页签和布局只依赖这个结果，不再区分页面来源。
   */
  abstract resolve(context: PageContext): PageView | Promise<PageView>
}

/**
 * 按稳定页面身份解析唯一实现；同一页面被多个包注册时立即报错。
 *
 * 判据是 `id`（= `key`）与 `meta.component` 两个名字都命中同一项时算重复 —— 与
 * `contribute()` 的 `id` 去重是同一条规则：同一身份出现两次就是装配错误，
 * 而不是「后注册者静默覆盖」。
 */
export function resolvePage(pages: readonly Page[], key: string): Page | undefined {
  const matches = pages.filter((page) => page.key === key || page.meta.component === key)
  if (matches.length > 1) throw new Error(`页面重复注册：${key}`)
  return matches[0]
}

export type ComponentModule = Component | { readonly default: Component }
export type ComponentLoader = () => Promise<ComponentModule>

export interface ComponentPageOptions {
  readonly key: string
  readonly component?: string
  readonly loader: ComponentLoader
  readonly meta?: PageMeta
}

export interface MountPageOptions {
  readonly key: string
  readonly component?: string
  readonly meta?: PageMeta
  /** 与插件 `registerPage` 的 mount 同形：拿到宿主容器，返回清理函数。 */
  readonly mount: (target: HTMLElement) => void | (() => void)
}

/**
 * 把 `mount(target)` 形式的页面（运行期二进制插件）适配为统一 Page。
 *
 * 插件页面没有宿主可扫描的 `.vue` 源文件，只提供一个挂载函数；这里负责创建容器、
 * 挂载以及组件卸载时执行清理，路由、页签、选壳与权限仍走与组件页同一条路径。
 */
export class MountPage extends Page {
  readonly kind = 'component' as const
  readonly key: string
  readonly meta: PageMeta
  readonly routeComponent: Component

  constructor(options: MountPageOptions) {
    super()
    this.key = options.key
    this.meta = { component: options.component ?? options.key, ...options.meta }
    const mount = options.mount
    this.routeComponent = defineComponent({
      name: `MountPage:${options.key}`,
      setup() {
        const host = ref<HTMLElement>()
        let dispose: (() => void) | undefined
        onMounted(() => {
          if (host.value !== undefined) dispose = mount(host.value) ?? undefined
        })
        onBeforeUnmount(() => {
          dispose?.()
          dispose = undefined
        })
        return () => h('div', { ref: host, class: 'mount-page-host' })
      }
    })
  }

  resolve(): PageView {
    return { kind: this.kind, component: this.routeComponent }
  }
}

/** 把 `pages.ts` 的异步组件 loader 适配为统一 Page。 */
export class ComponentPage extends Page {
  readonly kind = 'component' as const
  readonly key: string
  readonly meta: PageMeta
  readonly routeComponent: Component

  constructor(options: ComponentPageOptions) {
    super()
    this.key = options.key
    this.meta = {
      component: options.component ?? options.key,
      ...options.meta
    }
    this.routeComponent = defineAsyncComponent(async () => {
      const loaded = await options.loader()
      return 'default' in loaded ? loaded.default : loaded
    })
  }

  resolve(): PageView {
    return { kind: this.kind, component: this.routeComponent }
  }
}

export interface DocumentPageOptions<TDocument> {
  readonly key: string
  readonly renderer: Component
  readonly load: (context: PageContext) => TDocument | Promise<TDocument>
  readonly meta?: PageMeta
}

abstract class DocumentPage<TDocument> extends Page {
  readonly key: string
  readonly meta: PageMeta
  readonly renderer: Component
  readonly kind: 'metadata' | 'canvas'
  private readonly loadDocument: DocumentPageOptions<TDocument>['load']

  constructor(kind: 'metadata' | 'canvas', options: DocumentPageOptions<TDocument>) {
    super()
    this.kind = kind
    this.key = options.key
    this.meta = { ...options.meta }
    this.renderer = options.renderer
    this.loadDocument = options.load
  }

  async resolve(context: PageContext): Promise<PageView> {
    const document = await this.loadDocument(context)
    return {
      kind: this.kind,
      component: this.renderer,
      props: { document, page: this, context }
    }
  }
}

/** 低代码元数据页面：payload 交给元数据渲染器，宿主只处理统一 PageView。 */
export class MetadataPage<TDocument = unknown> extends DocumentPage<TDocument> {
  constructor(options: DocumentPageOptions<TDocument>) {
    super('metadata', options)
  }
}

/** 画布页面：画布文档交给画布渲染器，宿主不关心文档来自数据库还是发布快照。 */
export class CanvasPage<TDocument = unknown> extends DocumentPage<TDocument> {
  constructor(options: DocumentPageOptions<TDocument>) {
    super('canvas', options)
  }
}
