// 后端 OpenAPI → 接口库的同步计划：纯函数，不碰网络、不落库。
//
// 为什么「同步」不是「导入」：导入（`openApi.mjs`）是人对着一份文件说「把这些建出来」，
// 冲突就改名；同步是**后端就是真源**，于是三件事必须分开答：
//   * 后端有、库里没有 → 新建；
//   * 两边都有且一致 → 未变（不写库，否则每次同步都会推进一次修订与一条历史）；
//   * 两边都有但不一致 → 冲突，**默认不覆盖**。
// 最后一条是这套机制能不能用的关键。接口资产上可能已经有人填过占位符名称、
// 改过说明、加过调用逻辑；没人看着就把它们覆盖回后端的样子，等于把组态里的
// 一整个画面事件的取值路径改掉 —— 而那不会立刻报错，只会在下次轮询时读到空值。
// 所以「冲突」只报告，交给人在编辑器里决定。

import { openApiOperations } from './openapi.mjs'

/** 后端同步默认落在宿主通道：这些端点是**本应用自己**的接口，鉴权与租户由宿主注入。 */
export const SYNC_TRANSPORT = 'host'

/**
 * 一致性指纹：只比「声明」里能决定一次请求的字段，且键序固定。
 *
 * 为什么不比整个 `content`：`logic`（调用逻辑）与 `testVariables` 这类是使用者
 * 加上去的、与后端契约无关的东西；把它们算进指纹，会让「有人给接口写了一段逻辑」
 * 变成一条永久冲突 —— 那条冲突永远无法消除，于是整个同步界面只剩噪声。
 */
export function apiContentFingerprint(content) {
  const value = content && typeof content === 'object' ? content : {}
  return JSON.stringify([
    String(value.method ?? '').toUpperCase(),
    String(value.url ?? ''),
    String(value.transport ?? 'external'),
    normalize(value.headers),
    normalize(value.params),
    normalize(value.data),
    typeof value.body === 'string' ? value.body : '',
    String(value.description ?? '')
  ])
}

/** 稳定序列化：对象按 key 排序、数组保持顺序、`undefined` 视为不存在。 */
function normalize(value) {
  if (value === undefined || value === null) return null
  if (Array.isArray(value)) return value.map(normalize)
  if (typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => [key, normalize(value[key])])
  )
}

/** 后端文档的一份接口声明（同步计划的输入形状）。 */
/**
 * @typedef {object} SyncDraft
 * @property {string} code
 * @property {string} name
 * @property {string} method
 * @property {string} url
 * @property {string} [description]
 * @property {Record<string, unknown>} [params]
 * @property {unknown} [data]
 * @property {Record<string, unknown>} [headers]
 * @property {string} [body]
 */

/**
 * 后端 OpenAPI 文档 → 宿主管道的接口草稿。
 *
 * 与 `openApiOperations`（外部接口）的区别只有两处，都是**协议**层面的：
 *
 * | 项 | 外部接口 | 宿主接口 |
 * | --- | --- | --- |
 * | URL | `servers[0].url` + 路径 | 只保留路径（前缀由宿主的请求客户端补） |
 * | 查询参数 | 拼进 URL 的 `?a={{a}}` | `params` 对象模板（宿主客户端自己序列化） |
 * | 请求体 | `body` 文本 | `data` JSON 模板 |
 *
 * 为什么不能沿用外部那一套：`transport: 'host'` 的校验器明确禁止 `headers` / `body`
 * —— 那两项在宿主通道上等于「让资产能改写认证头」，是刻意关掉的能力。拼进 URL 的
 * 查询串也能跑，但会和宿主的 `params` 序列化叠成两份来源。所以这里换投影，
 * 而不是放宽校验。
 */
export function hostDraftsOf(document, options = {}) {
  // `baseUrl: ''` 让 `openApiOperations` 只给路径（它本来就把 `:id` / `{id}` 换成 `{{id}}`）。
  // `maxOperations` 放宽到后端文档的规模：默认的 500 是给「粘贴错文件」设的保护，
  // 而这里收到的文档由本应用的路由表生成。
  const drafts = openApiOperations(document, {
    pathsOnly: true,
    maxOperations: options.maxOperations ?? 5000
  })
  return drafts.map((draft) => {
    const [path, search = ''] = String(draft.url).split('?')
    const params = queryTemplateOf(search)
    const data = dataTemplateOf(draft.body)
    return {
      code: draft.code,
      name: draft.name,
      method: draft.method,
      url: path,
      ...(draft.description ? { description: draft.description } : {}),
      ...(params ? { params } : {}),
      ...(data === undefined ? {} : { data })
    }
  })
}

/**
 * `?a={{a}}&b={{b}}` → `{a: '{{a}}', b: '{{b}}'}`。
 *
 * 只收占位符，其余（分页、关键词、时间范围这类可选过滤器）**不写进模板**：
 * 宿主通道的 `params` 是「逐项替换」的模板，一个 `{{keyword}}` 就是一条硬要求 ——
 * 调用时变量缺失会直接抛 `接口变量缺失：keyword`。原来的外部接口投影也是这个
 * 判据（`LOCATING_QUERY`），这里沿用同一份，不另立一套。
 */
function queryTemplateOf(search) {
  if (!search) return undefined
  const params = {}
  for (const pair of search.split('&')) {
    if (!pair) continue
    const index = pair.indexOf('=')
    const name = decodeURIComponent(index < 0 ? pair : pair.slice(0, index))
    const value = index < 0 ? '' : pair.slice(index + 1)
    if (!name || !/^\{\{\s*[A-Za-z_]/.test(value)) continue
    params[name] = value
  }
  return Object.keys(params).length ? params : undefined
}

/** 请求体示例 → `data` 模板；不是 JSON 对象就放弃（宿主接口的请求体必须是 JSON 值）。 */
function dataTemplateOf(body) {
  if (typeof body !== 'string' || !body.trim()) return undefined
  try {
    const value = JSON.parse(body)
    return value !== null && typeof value === 'object' ? value : undefined
  } catch {
    return undefined
  }
}

/** 草稿 → 资产 content（宿主通道的协议字段）。 */
export function hostContentOf(draft) {
  return {
    transport: SYNC_TRANSPORT,
    method: draft.method,
    url: draft.url,
    ...(draft.params === undefined ? {} : { params: draft.params }),
    ...(draft.data === undefined ? {} : { data: draft.data }),
    ...(draft.description === undefined ? {} : { description: draft.description })
  }
}

/**
 * 接口的**地址键**：方法 + 路径。它是「同一个端点」的判据，与标识无关。
 *
 * 为什么计划不能只按 `code` 比对：同一个端点在本仓有**两种合法标识**。
 * 内置的九条（`DEFAULT_SCADA_PAGE_APIS`，`asset-service.ts`）用语义化的手写标识
 * —— `scada_page_read` / `scada_page_publish` / `page_api_07bf0a60bd2125c436e2`
 * —— 而文档里的标识是路由推导出来的 `operationId`（`get_iot_scada_asset_pages_code`）。
 * 两者指向同一个地址。只按 `code` 比对时，实测（2026-11-28 真实后端，573 operation）：
 *
 * ```
 * plan: create 483  unchanged 8  stale 9        ← 9 条内置接口被当成「后端已无」
 * 库里同地址多标识 6
 *   GET /iot/scada-asset/pages/{{code}} → [get_iot_scada_asset_pages_code, scada_page_read]
 * ```
 *
 * 也就是说：同一地址被建了两份，而真正「后端已无」的一条也没有 —— 两边都是假信号。
 * 用地址键补这一条，`create` 不再重复建，`stale` 也不再误报。
 */
function addressOf(content) {
  const value = content && typeof content === 'object' ? content : {}
  return `${String(value.method ?? '').toUpperCase()} ${String(value.url ?? '')}`
}

/**
 * 计划：拿后端的草稿清单与库里的现存接口比对。
 *
 * @param {SyncDraft[]} drafts 后端声明（{@link hostDraftsOf} 的输出）
 * @param {{ code: string, name?: string, content?: Record<string, unknown> }[]} assets 库里的接口资产
 * @param {{ limit?: number }} [options] `limit` 是本轮允许**新建**的条数上限（配额）。
 * @returns {{
 *   create: SyncDraft[],
 *   unchanged: SyncDraft[],
 *   conflict: { draft: SyncDraft, asset: object }[],
 *   alias: { draft: SyncDraft, asset: object }[],
 *   stale: object[],
 *   skipped: SyncDraft[],
 *   total: number, limit: number
 * }}
 */
export function openApiSyncPlan(drafts, assets, options = {}) {
  const limit =
    Number.isInteger(options.limit) && options.limit >= 0 ? options.limit : Number.MAX_SAFE_INTEGER
  const byCode = new Map()
  /** 地址键 → 库里那条资产（同一个地址只留第一条，仅用于报告）。 */
  const byAddress = new Map()
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (!asset || typeof asset.code !== 'string') continue
    byCode.set(asset.code, asset)
    const address = addressOf(asset.content)
    if (address.trim() && !byAddress.has(address)) byAddress.set(address, asset)
  }
  const create = []
  const unchanged = []
  const conflict = []
  const alias = []
  const skipped = []
  const codes = new Set()
  /** 文档声明的地址集合：`stale` 要按它判「后端还有没有这个端点」。 */
  const addresses = new Set()
  for (const draft of Array.isArray(drafts) ? drafts : []) {
    if (!draft || typeof draft.code !== 'string') continue
    codes.add(draft.code)
    const expected = hostContentOf(draft)
    addresses.add(addressOf(expected))
    const asset = byCode.get(draft.code)
    if (asset !== undefined) {
      if (apiContentFingerprint(asset.content) === apiContentFingerprint(expected)) {
        unchanged.push(draft)
      } else {
        conflict.push({ draft, asset })
      }
      continue
    }
    // 标识不同但地址相同：库里**已经有这个端点**了（内置接口就是这么来的）。
    // 再建一份只会让同一地址出现两条、两条都进轮询，还把 500 的配额白吃一份。
    const twin = byAddress.get(addressOf(expected))
    if (twin !== undefined) {
      alias.push({ draft, asset: twin })
      continue
    }
    if (create.length < limit) create.push(draft)
    else skipped.push(draft)
  }
  // 库里有、后端没有（标识与地址都没命中）：**不删**。后端少一条的可能原因太多
  // （端点改名、包没装、文档端点被关掉），而删掉一条仍被画面事件引用的接口对现场是可见故障。
  // 注意判据是「code 与地址都不在文档里」：只判 code 会把那九条内置接口报成「后端已无」。
  const stale = [...byCode.values()].filter(
    (asset) => !codes.has(asset.code) && !addresses.has(addressOf(asset.content))
  )
  return {
    create,
    unchanged,
    conflict,
    alias,
    stale,
    skipped,
    total: Array.isArray(drafts) ? drafts.length : 0,
    limit
  }
}
