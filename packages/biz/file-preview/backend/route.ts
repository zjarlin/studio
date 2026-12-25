/**
 * `/file-preview/**` 的 6 条端点。
 *
 * | 端点 | 方法 | 语义 |
 * | --- | --- | --- |
 * | `/formats` | GET | 格式表 + 内联上限 |
 * | `/detect` | POST | 文件名 → 渲染器 |
 * | `/history` | GET / POST / DELETE | 列表（最多 100 条）/ 保存 / 删一条 |
 * | `/history/open` | POST | 取回一条的正文（base64） |
 * | `/history/all` | DELETE | 清空当前用户全部历史 |
 *
 * ## 与前缀的对应关系
 *
 * 旧插件挂在 AIO 宿主的 `/api/*` 下（`/api/formats`、`/api/history`…）。本仓的
 * 所有功能端点都在 `/admin-api/<feature>/**`，所以统一加 `file-preview` 一段。
 * 段名选 `file-preview` 而不是 `preview`：`preview` 太泛（组态预览、告警预览都在用），
 * 而这条链路上的一切都围绕「文件」。
 *
 * ## 身份
 *
 * 租户与用户**只从宿主上下文取**（`visitTenantIdOf` / `userIdOf`），请求体里的
 * 同名字段一律忽略 —— 旧插件也是「host 注入，浏览器不能指定」。少了这条，
 * 一个用户可以用别人 id 的请求读别人的历史。
 */
import {
  createRoutePlugin,
  defineRuntimeRoutes,
  receiveJsonBody,
  type AnyElysia,
} from '@zjarlin/platform-http/backend'
import { platformError, userIdOf, visitTenantIdOf, type HttpContext } from '@zjarlin/platform-http/shared'
import type { PreviewHistorySave } from '../shared/models.ts'
import { isPreviewFailure } from './service/errors.ts'
import type { PreviewService } from './service/preview-service.ts'

const ROUTE_KEY = '/file-preview'
const DOC_TAG = '文件预览'

function doc(summary: string): { summary: string; tags: string[] } {
  return { summary, tags: [DOC_TAG] }
}

/** 身份：租户 + 用户；缺任一即 401（宿主切面已判过一次，这里是兜底）。 */
function ownerOf(context: HttpContext): { tenantId: string; userId: string } {
  const tenantId = String(visitTenantIdOf(context) ?? '')
  const userId = String(userIdOf(context) ?? '')
  if (tenantId === '' || userId === '') {
    throw platformError('authentication', '未登录或令牌已失效')
  }
  return { tenantId, userId }
}

/**
 * 把 service 的调用收敛成一句。
 *
 * 只做一件事：让 `platformError` 原样通过。其余异常**不在这里翻译** —— 宿主会把
 * 未捕获异常记成 500 并打进日志，硬包一层只会丢掉栈。
 */
async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (isPreviewFailure(error)) throw error
    throw error
  }
}

export function filePreviewHttpPlugin(service: PreviewService): AnyElysia {
  return createRoutePlugin(ROUTE_KEY, (app) => {
    defineRuntimeRoutes(app)
      .get('/formats', () => service.capabilities(), doc('列出支持的格式与内联上限'))
      .post(
        '/detect',
        async ({ rawBody, request }) => {
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          const filename = typeof body.filename === 'string' ? body.filename : ''
          return { filename, renderer: service.detect(filename) }
        },
        doc('按文件名判断渲染器'),
      )
      .get(
        '/history',
        ({ context }) => guarded(async () => {
          const { tenantId, userId } = ownerOf(context as HttpContext)
          return service.list(tenantId, userId)
        }),
        doc('查询最近打开的预览文件'),
      )
      .post(
        '/history',
        ({ context, rawBody, request }) => guarded(async () => {
          const { tenantId, userId } = ownerOf(context as HttpContext)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          return service.save(tenantId, userId, body as unknown as PreviewHistorySave)
        }),
        doc('保存一条预览历史'),
      )
      .delete(
        '/history',
        ({ context, request }) => guarded(async () => {
          const { tenantId, userId } = ownerOf(context as HttpContext)
          const id = new URL(request.url).searchParams.get('id') ?? ''
          await service.remove(tenantId, userId, id)
          return true
        }),
        doc('删除一条预览历史'),
      )
      .post(
        '/history/open',
        ({ context, rawBody, request }) => guarded(async () => {
          const { tenantId, userId } = ownerOf(context as HttpContext)
          const body = receiveJsonBody(rawBody, request.headers.get('content-type'))
          const id = typeof body.id === 'string' ? body.id : ''
          return service.open(tenantId, userId, id)
        }),
        doc('取回一条预览历史的正文'),
      )
      .delete(
        '/history/all',
        ({ context }) => guarded(async () => {
          const { tenantId, userId } = ownerOf(context as HttpContext)
          await service.clear(tenantId, userId)
          return true
        }),
        doc('清空当前用户的预览历史'),
      )
    return app
  })
}
