import { Service, type Context } from '@deepseek-ai/cordis'
import { Page, resolvePage } from './page.ts'

/**
 * Page 的运行期接缝。
 *
 * 页面实现不维护第二份模块级数组：静态页面由 `@Single(Page)` 进入容器，
 * 构建期 catalog 页面由宿主在路由插件的 Fiber 中 `contribute(Page, ...)`（追加）。
 * 这里每次都从当前容器读取，页面包卸载后不会留下旧页面。
 */
export class PageContributions extends Service {
  static inject = ['di']

  constructor(ctx: Context) {
    super(ctx, 'page')
  }

  /** 全部页面：容器是唯一来源，名字跟着桥的 `useAll`（`getAll` 是保留的旧名）。 */
  useAll(): readonly Page[] {
    return this.ctx.di.useAll(Page)
  }

  find(key: string): Page | undefined {
    return resolvePage(this.useAll(), key)
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    page: PageContributions
  }
}

export const pageRuntime = PageContributions
