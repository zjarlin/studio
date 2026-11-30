import test from 'node:test'
import assert from 'node:assert/strict'
import { validateApiContent } from '../frontend/api-content.mjs'
import {
  apiContentFingerprint,
  hostContentOf,
  hostDraftsOf,
  openApiSyncPlan
} from '../frontend/openapi-sync.mjs'

/** 与后端 `openApiDocumentOf` 同形的最小文档：一个 GET、一个带路径参数与请求体的 POST。 */
const DOC = {
  openapi: '3.1.0',
  info: { title: '应用后端', version: '0.1.0' },
  servers: [{ url: '/admin-api' }],
  paths: {
    '/system/post/page': {
      get: {
        operationId: 'get_system_post_page',
        summary: '分页查询',
        parameters: [
          { name: 'pageNo', in: 'query', required: true, schema: { type: 'number' } },
          { name: 'keyword', in: 'query', schema: { type: 'string' } }
        ]
      }
    },
    '/iot/scada-asset/apis/{code}': {
      get: { operationId: 'get_iot_scada_asset_apis_code', summary: '读取接口资产' }
    },
    '/system/post/create': {
      post: {
        operationId: 'post_system_post_create',
        requestBody: {
          required: false,
          content: {
            'application/json': {
              example: { name: '岗位', code: 'probe' }
            }
          }
        }
      }
    },
    '/system/post/delete': {
      delete: {
        operationId: 'delete_system_post_delete',
        responses: { '404': { description: '尚未实现' } },
        'x-reserved': true
      }
    }
  }
}

test('后端文档 → 宿主草稿：URL 只留路径，查询参数进 params，请求体进 data', () => {
  const drafts = hostDraftsOf(DOC)
  const page = drafts.find((draft) => draft.code === 'get_system_post_page')
  assert.equal(page.method, 'GET')
  assert.equal(page.url, '/system/post/page')
  // 只有 required / 定位型参数进模板：`keyword` 是可选的过滤器，写进去会让
  // 每次调用都因「缺变量」报错（`api-value`/`host-api` 的模板是逐项替换的）。
  assert.deepEqual(page.params, { pageNo: '{{pageNo}}' })
  assert.equal(page.name, '分页查询')

  const create = drafts.find((draft) => draft.code === 'post_system_post_create')
  assert.equal(create.method, 'POST')
  assert.equal(create.url, '/system/post/create')
  assert.deepEqual(create.data, { name: '岗位', code: 'probe' })
  // 宿主通道不允许原始请求体：那是「让资产改写认证头/正文」的口子。
  assert.equal(create.body, undefined)
})

test('路径参数成为 {{name}} 占位符，宿主接口校验通过', () => {
  const drafts = hostDraftsOf(DOC)
  const one = drafts.find((draft) => draft.code === 'get_iot_scada_asset_apis_code')
  assert.equal(one.url, '/iot/scada-asset/apis/{{code}}')
  // 每一条都要能通过保存前的协议校验，否则同步会在第 N 条上断掉。
  for (const draft of drafts) {
    assert.doesNotThrow(() => validateApiContent(hostContentOf(draft)), draft.code)
  }
})

test('operationId 稳定：两次投影得到同一批 code（同步按 code 比对）', () => {
  assert.deepEqual(
    hostDraftsOf(DOC).map((draft) => draft.code),
    hostDraftsOf(JSON.parse(JSON.stringify(DOC))).map((draft) => draft.code)
  )
})

test('指纹只比协议声明：键序无关，调用逻辑与测试变量不影响', () => {
  const base = { transport: 'host', method: 'GET', url: '/system/post/page', params: { a: 1, b: 2 } }
  assert.equal(apiContentFingerprint(base), apiContentFingerprint({ params: { b: 2, a: 1 }, url: '/system/post/page', method: 'get', transport: 'host' }))
  // logic / testVariables 都不参与：那两样是使用者加的，与后端契约无关。
  // 把它们算进指纹，「有人给接口写了逻辑」就会变成一条永远消不掉的冲突。
  assert.equal(
    apiContentFingerprint({ ...base, logic: { language: 'ts', source: 'return 1' } }),
    apiContentFingerprint({ ...base, logic: { language: 'ts', source: 'return 2' }, testVariables: '{}' })
  )
})

test('计划：新端点进 create，未变进 unchanged，改过的不覆盖而是 conflict', () => {
  const drafts = hostDraftsOf(DOC)
  const pageDraft = drafts.find((draft) => draft.code === 'get_system_post_page')
  const createDraft = drafts.find((draft) => draft.code === 'post_system_post_create')
  const assets = [
    // 与后端完全一致
    { code: pageDraft.code, content: hostContentOf(pageDraft) },
    // 人改过 URL：默认不覆盖
    { code: createDraft.code, content: { ...hostContentOf(createDraft), url: '/system/post/upsert' } }
  ]
  const plan = openApiSyncPlan(drafts, assets)
  assert.deepEqual(plan.unchanged.map((draft) => draft.code), ['get_system_post_page'])
  assert.deepEqual(plan.conflict.map((item) => item.draft.code), ['post_system_post_create'])
  assert.deepEqual(plan.create.map((draft) => draft.code), [
    'get_iot_scada_asset_apis_code',
    'delete_system_post_delete'
  ])
  assert.equal(plan.total, 4)
})

test('计划：后端没有的资产进 stale，且不会被删除', () => {
  const plan = openApiSyncPlan(hostDraftsOf(DOC), [{ code: 'page_api_legacy', content: {} }])
  assert.deepEqual(plan.stale.map((asset) => asset.code), ['page_api_legacy'])
  // 计划里没有任何「删除」字段：删资产是另一个动作（`ports.archive`），要人点。
  assert.deepEqual(Object.keys(plan).sort(), [
    'alias',
    'conflict',
    'create',
    'limit',
    'skipped',
    'stale',
    'total',
    'unchanged'
  ])
})

test('计划：标识不同但地址相同的已有接口不重复建，也不报「后端已无」', () => {
  // 真实形状（2026-11-28 对 573 operation 的后端实测）：内置九条用**手写**标识，
  // 文档里的标识是路由推导出来的 `operationId`，两者指向同一个端点。
  // 只按 code 比对时：`GET /iot/scada-asset/pages/{{code}}` 被建两份，
  // 而 `scada_page_read` 被算进 `stale`（「后端已无」）—— 两边都是假信号。
  const [draft] = hostDraftsOf({
    openapi: '3.1.0',
    info: { title: '应用后端', version: '0.1.0' },
    paths: { '/iot/scada-asset/pages/{code}': { get: { operationId: 'get_iot_scada_asset_pages_code' } } }
  })
  const builtin = {
    code: 'scada_page_read',
    name: '读取发布页面',
    content: { transport: 'host', method: 'GET', url: '/iot/scada-asset/pages/{{code}}', params: '{{params}}' }
  }
  const plan = openApiSyncPlan([draft], [builtin])
  assert.deepEqual(plan.create, [])
  assert.deepEqual(plan.alias.map((item) => [item.draft.code, item.asset.code]), [
    ['get_iot_scada_asset_pages_code', 'scada_page_read']
  ])
  // 地址还在，就不该被报成「后端已无」—— 删掉它会让画面事件的取值路径悬空。
  assert.deepEqual(plan.stale, [])
  // 同一份库里资产、同一个标识：走回「未变」。
  const same = openApiSyncPlan([draft], [{ ...builtin, code: draft.code, content: hostContentOf(draft) }])
  assert.deepEqual(same.unchanged.map((item) => item.code), ['get_iot_scada_asset_pages_code'])
  assert.deepEqual(same.alias, [])
})

test('计划：地址相同但方法不同不算同一端点，仍然新建', () => {
  const drafts = hostDraftsOf({
    openapi: '3.1.0',
    info: { title: '应用后端', version: '0.1.0' },
    paths: { '/system/post/page': { post: { operationId: 'post_system_post_page' } } }
  })
  const plan = openApiSyncPlan(drafts, [
    { code: 'scene_page_get', content: { transport: 'host', method: 'GET', url: '/system/post/page' } }
  ])
  assert.deepEqual(plan.create.map((draft) => draft.code), ['post_system_post_page'])
  assert.deepEqual(plan.alias, [])
})

test('计划：配额用满时把剩下的归到 skipped，而不是让保存中途 400', () => {
  const drafts = hostDraftsOf(DOC)
  const plan = openApiSyncPlan(drafts, [], { limit: 2 })
  assert.equal(plan.create.length, 2)
  assert.equal(plan.skipped.length, 2)
  assert.equal(plan.limit, 2)
  const everything = openApiSyncPlan(drafts, [])
  assert.equal(everything.create.length, 4)
  assert.equal(everything.skipped.length, 0)
})

test('计划：空文档 / 空库 / 垃圾输入不抛错', () => {
  assert.deepEqual(openApiSyncPlan([], []), {
    create: [],
    unchanged: [],
    conflict: [],
    alias: [],
    stale: [],
    skipped: [],
    total: 0,
    limit: Number.MAX_SAFE_INTEGER
  })
  assert.equal(openApiSyncPlan(undefined, undefined).total, 0)
})
