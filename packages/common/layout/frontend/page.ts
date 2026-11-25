import { defineAsyncComponent, type Component } from 'vue'

export type PageKind = 'component' | 'metadata' | 'canvas'

export interface PageMeta {
  readonly component?: string
  readonly mobileScreen?: boolean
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

export abstract class Page {
  abstract readonly key: string
  abstract readonly kind: PageKind
  abstract readonly meta: PageMeta

  /**
   * 解析页面的最终 Vue 视图。
   *
   * 组件页直接返回页面组件；元数据页和画布页返回统一的渲染器与 payload。
   * 路由、页签和布局只依赖这个结果，不再区分页面来源。
   */
  abstract resolve(context: PageContext): PageView | Promise<PageView>
}

/** 按稳定页面身份解析唯一实现；同一页面被多个包注册时立即报错。 */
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
