import {
  LEGACY_BODY_SHAPE_ERROR,
  type RouteDetail,
} from '@zjarlin/platform-http/backend'
import { KtorUrlDecodeException, ktorDecodeUrlPathPart } from '@zjarlin/platform-wire/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'

/**
 * 这六条在接口库里归到哪一栏。
 *
 * 与 `system-file` / `system-sms` 一样只用**一个**中文栏目名：六条是同一个
 * `runtime_resource` 登记表上的六个动作，拆栏会让「资源清单 / 描述符 / 分页 / 写入」
 * 散在不同抽屉里 —— 而它们从来是连着用的（列表页先取清单，再取描述符，再分页）。
 */
const RUNTIME_CRUD_DOC_TAG = '运行期 CRUD'

/** 一条端点的文档字段，直接喂给 `defineRuntimeRoutes` 的 `detail`。 */
export function runtimeCrudDetailOf(summary: string): RouteDetail {
  return { summary, tags: [RUNTIME_CRUD_DOC_TAG] }
}

/**
 * `path` 的第 3 段（`/runtime-crud/<code>/<operation>`），单次、按 Ktor 规则解码。
 *
 * 为什么不用 Elysia 的 `params.code`：实测（bun 1.4.2 + elysia，2026-11-22）
 * `params.code` 对 `%2F` 不解码、对解码失败的段给 `undefined`：
 *
 * | 请求路径 | `params.code` |
 * | --- | --- |
 * | `/runtime-crud/orders/metadata` | `"orders"` |
 * | `/runtime-crud/a%2Fb/metadata` | `"a%2Fb"`（没解码） |
 * | `/runtime-crud/%E0%A4%A/metadata` | `undefined`（解码失败被丢掉） |
 * | `/runtime-crud/%zz/metadata` | `undefined` |
 *
 * 而 JVM 上 `/runtime-crud/%25zz/metadata` 是 `404 资源不存在`（`code` = `%zz`），
 * 旧 TS 的 catch 分支回 `400 资源编码非法` —— 那个判据在 Kotlin 冻结源里没有任何
 * 一处，属自造。这里保留「解不开 → 400 请求体缺失、格式错误或 Content-Type 不受支持」
 * 这一句既有文案（Ktor 的 `respondRequestBodyError()`），与适配器同一口径。
 *
 * 也不解两次（实测 JVM：`%2525` → 字面量 `%25`、`%41` → `A`、`sim%75lator` → 命中）。
 */
export function resourceCodeOf(request: Request): string {
  const segment = new URL(request.url).pathname.split('/')[2] ?? ''
  try {
    return ktorDecodeUrlPathPart(segment)
  } catch (error) {
    if (error instanceof KtorUrlDecodeException) {
      throw platformError('validation', LEGACY_BODY_SHAPE_ERROR)
    }
    throw error
  }
}

/**
 * 删除端点的主键：在路由边界判空（`缺少主键` 是 400，不是「资源不存在」）。
 *
 * 与 Kotlin 的 `call.request.queryParameters["id"] ?: throw` 同位置：不把空主键
 * 交给数据层（那里只能报「资源不存在」，前端会以为记录被删了）。
 */
export function requireDeleteIdOf(request: Request): string {
  const id = new URL(request.url).searchParams.get('id')?.trim() ?? ''
  if (id.length === 0) {
    throw platformError('validation', '缺少主键')
  }
  return id
}

/**
 * 查询串 → 普通对象（`page` 的入参形状）。
 *
 * **重复键取最后一个**，与 `recordOf` / `Map` 语义一致：旧协议里 `?pageNo=2&pageNo=1`
 * 在 runtime CRUD 上走的就是这条通道，与 `legacySingleParameter`（重复键 400）
 * 是两个不同的端点族，不要合并。
 */
export function queryRecordOf(request: Request): Readonly<Record<string, string>> {
  const result: Record<string, string> = {}
  for (const [key, value] of new URL(request.url).searchParams) {
    result[key] = value
  }
  return result
}

/**
 * 草案请求的参数。
 *
 * `columns` 用**逗号分隔**而不是重复键：它与既有 `?ids=a,b` 那族同形（本仓的
 * 查询串约定），而重复键在 `/page` 上已经被「取最后一个」占了 —— 两套语义共存
 * 会让「`columns=a&columns=b` 到底登记几列」变成一个要试才知道的问题。
 *
 * 表名缺失交给 `RuntimeCrud.registrationDraft()` 报 400（与 `delete` 缺 `id`
 * 同一处置：**在方法里**拒绝，不在路由边界复制一遍判据）。
 */
export function draftRequestOf(request: Request): {
  readonly table: string
  readonly code?: string
  readonly columns?: readonly string[]
  readonly tenantColumn?: string
  readonly title?: string
} {
  const params = new URL(request.url).searchParams
  const text = (key: string): string | undefined => {
    const value = params.get(key)?.trim()
    return value === undefined || value.length === 0 ? undefined : value
  }
  const columns = params.get('columns')
    ?.split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  const table = text('table')
  const code = text('code')
  const tenantColumn = text('tenantColumn')
  const title = text('title')
  return {
    // 缺表名时留空串：判据在 `registrationDraft()` 里（一处，不是两处）。
    table: table ?? '',
    ...(code === undefined ? {} : { code }),
    ...(columns === undefined || columns.length === 0 ? {} : { columns }),
    ...(tenantColumn === undefined ? {} : { tenantColumn }),
    ...(title === undefined ? {} : { title }),
  }
}
