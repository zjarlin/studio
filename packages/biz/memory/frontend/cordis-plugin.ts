import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import type { RequestClient } from '@zjarlin/http'
import { MemoryService } from '../shared/service.ts'
import { HttpMemoryService } from '../shared/api.ts'

/**
 * 「随心记」在插件市场里的条目，同时是它前端服务的**唯一**安装点。
 *
 * ## 为什么服务绑定写在这里，而不是 `shared/api.ts` 的 `@Single`
 *
 * `@Single` 是启动期全局清单：`InversifyUi` 建容器时无条件把它绑进去，与市场状态无关。
 * 结果就是「卸载」只让卡片变回「安装」——容器里那份实现还在，页面照旧能打开。
 * 热插拔要先把这个洞补上：装 = 在**本次安装的 Fiber** 上绑定，卸 = 随 Fiber 解绑。
 *
 * `ctx.di.bindInstance()` 在 Cordis 宿主里把 `this.ctx` 指到调用方 Fiber，
 * 所以回收跟着这次安装走（与 §「运行期贡献必须用 bindInstance/contribute」同一条）。
 *
 * ## `pages` 为什么必须写
 *
 * 页面由宿主构建期目录（`virtual:page-catalog`）统一注册进路由，市场条目是运行期开关，
 * 两者之间没有天然联系。`pages` 是「这个条目拥有哪一页」的唯一判据，值就是页面
 * `v-meta` 采集出来的 `component`（`frontend/views/memory/index.vue` 的锚点）。
 * 少了它，卸载只会解绑服务、侧栏「知识工具 → 随心记」还在，点进去因为取不到
 * `MemoryService` 白屏。
 */
export default createPluginMarketRegistration({
  id: 'memory/workspace',
  name: '随心记',
  description: '加密笔记与知识资料收件、团队空间、知识图谱与 Wiki、秘密授权、SSH 主机元数据与分享外链。',
  category: 'business',
  publisher: '随心记',
  // 构建期就装上（用户不该先点一次「安装」），但市场里可以关掉 —— 这就是热插拔。
  defaultEnabled: true,
  pages: ['memory/index'],
  plugin: {
    name: 'memory/workspace',
    // `di` 是 Inversify 容器的服务名；`host:request` 让宿主请求端口就绪后才 apply。
    inject: ['di', 'host:request'],
    apply(ctx) {
      const request = ctx.get('host:request')?.value as RequestClient | undefined
      if (request === undefined) {
        throw new Error('memory/workspace: host:request 未绑定，无法创建 HTTP 实现')
      }
      ctx.di.bindInstance(MemoryService, new HttpMemoryService(request))
    }
  }
})
