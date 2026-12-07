import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import type { RequestClient } from '@zjarlin/http'
import { FilePreviewService } from '../shared/service.ts'
import { HttpFilePreviewService } from '../shared/api.ts'

/**
 * 「文件预览」在插件市场里的条目，同时是它前端服务的**唯一**安装点。
 *
 * 与 `@zjarlin/memory-ui` / `@zjarlin/tunnel-ui` 同一条热插拔契约：
 * 服务绑定写在这**次安装的 Fiber** 上（`ctx.di.bindInstance`），市场里卸载会连同
 * HTTP 实现一起解绑；`pages` 让侧栏入口与路由一起消失。
 *
 * 为什么不用 `shared/api.ts` 上的 `@Single`：那是启动期全局清单，`InversifyUi`
 * 建容器时无条件绑进去，与市场状态无关 —— 卸载只会让卡片变回「安装」，
 * 页面照旧能开。`@Single` 保留是为了「不跑市场也不卸」的宿主能直接拿到实现。
 *
 * `defaultEnabled: true` + `builtIn: false`：构建期就装上（用户不该先点一次安装），
 * 但市场里可以关。后端 Controller 不受市场开关影响（属于宿主装配层），
 * 与随心记一致。
 */
export default createPluginMarketRegistration({
  id: 'file-preview/workspace',
  name: '文件预览',
  description: '图片 / PDF / Office / 文本 / Markdown / CAD / 3D / 压缩包 / 音视频的内嵌预览，含最近打开历史。',
  category: 'business',
  publisher: '文件预览',
  defaultEnabled: true,
  pages: ['file-preview/index'],
  plugin: {
    name: 'file-preview/workspace',
    inject: ['di', 'host:request'],
    apply(ctx) {
      const request = ctx.get('host:request')?.value as RequestClient | undefined
      if (request === undefined) {
        throw new Error('file-preview/workspace: host:request 未绑定，无法创建 HTTP 实现')
      }
      ctx.di.bindInstance(FilePreviewService, new HttpFilePreviewService(request))
    },
  },
})
