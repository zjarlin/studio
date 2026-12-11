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

  /**
   * 全部页面：容器是唯一来源。
   *
   * 名字与容器上的读入口一致（`getAll`），不叫 `useAll` —— `use*` 在本仓只留给
   * Vue 组合式函数（返回 `ComputedRef`）；Cordis service 上挂一个 `useAll`
   * 会让调用点以为要 `.value`。
   */
  getAll(): readonly Page[] {
    return this.ctx.di.getAll(Page)
  }

  find(key: string): Page | undefined {
    return resolvePage(this.getAll(), key)
  }
}

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    page: PageContributions
  }
}

export const pageRuntime = PageContributions
