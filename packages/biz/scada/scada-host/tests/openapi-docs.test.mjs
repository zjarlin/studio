import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequestClient } from '../../../../common/infra-ui/http/frontend/session-client.mjs'

/**
 * 「接口库同步后端 OpenAPI」这条读取路径的形状测试。
 *
 * ## 它守的是一条**已经踩过**的回归
 *
 * 第一版接线是 `fetchOpenApi: () => canvasRequest().get({ url: OPENAPI_DOCS_PATH })`。
 * 那看起来最自然（组态里所有请求都那么写），但 `canvasRequest()` 拿的是宿主
 * **策略层**（这里 import 的 `createRequestClient`），它对每个响应都要求
 * `{code,data,msg}` 信封；文档端点是**裸 JSON**（`plugins.ts` 故意不套信封）。
 *
 * 于是点「同步后端 OpenAPI」必然得到 `API 响应缺少业务状态码 code。` ——
 * 一句把人引向后端、实际是前端读错协议的错误。这个文件把两侧都钉住：
 *
 * 1. 裸文档**不能**交给策略层读（第一个用例，直接复现那句报错）；
 * 2. `fetchOpenApiDocument()` 的契约是「返回裸 JSON、不要求 code、不要求令牌」，
 *    用同一个 `HOST_NETWORK_FETCH` 接缝可以被完整替换（第二个与第三个用例）。
 *
 * 断言读的是**真的源码**（`frontend/api/http.ts`）：`.mjs` 用例里 import 那个 `.ts`
 * 需要 `@scada-host` 与 `@zjarlin/cordis-ext` 两组别名（`ui/scripts/scada/run-tests.mjs`
 * 提供），而这个文件要能在 `node --test` 下裸跑。所以这里做的是
 * 「形状 + 真实 transport 的对照」，不是重新实现一遍读取逻辑。
 */

/** 后端文档端点的**真实**响应形状：一个只有 `openapi/paths` 的裸对象。 */
const DOCUMENT = {
  openapi: '3.1.0',
  info: { title: '应用后端', version: '0.1.0' },
  servers: [{ url: '/admin-api' }],
  paths: {
    '/system/post/page': {
      get: { operationId: 'get_system_post_page', tags: ['system/post'], responses: {} }
    }
  }
}

const policyClient = (body) =>
  createRequestClient({
    mode: 'api',
    apiBase: '/admin-api',
    session: () => ({ accessToken: 'test-token', tenantId: 2002 }),
    demo: {
      request: () => {
        throw new Error('文档读取不得回退到演示数据')
      }
    },
    fetcher: async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/openapi+json; charset=utf-8' }
      })
  })

test('裸 OpenAPI 文档不能交给策略层客户端：它会要求 code 信封（回归证据）', async () => {
  // 这一条**故意**断言旧接线的失败形状。它绿说明缺陷仍然「可复现」，
  // 而不是说明「现在的实现坏了」——真正的实现走 `fetchOpenApiDocument`。
  await assert.rejects(
    () => policyClient(DOCUMENT).get({ url: '/studio/api/openapi/v3/api-docs' }),
    /API 响应缺少业务状态码 code/,
    '策略层接受裸文档的那一天，这条断言会红：那时要重新判断「同步」该走哪条通道'
  )
})

test('同一份文档套上信封后策略层能读，说明差别只在信封而不在内容', async () => {
  const value = await policyClient({ code: 0, data: DOCUMENT, msg: '' }).get({
    url: '/studio/api/openapi/v3/api-docs'
  })
  assert.deepEqual(value, DOCUMENT)
})

test('fetchOpenApiDocument 走物理那一跳：拼 apiBase、带 Accept、不带令牌与租户头', async () => {
  // 读源码而不是 import：这个包是 `.ts`，裸 `node --test` 没有 `@scada-host` /
  // `@zjarlin/cordis-ext` 别名。断言的是三件**协议**事实，正则足够钉住它们，
  // 而任何一条改动都会让这里红。
  const source = readFileSync(new URL('../frontend/api/http.ts', import.meta.url), 'utf8')
  const start = source.indexOf('export async function fetchOpenApiDocument')
  assert.ok(start > 0, 'fetchOpenApiDocument 必须存在（接口库同步的唯一读取口）')
  const body = source.slice(start)

  // 读口在调用期问容器（`getServiceOptional`），拿不到就退到 `globalThis.fetch`：
  // 这是「物理那一跳」的兜底，不是配置默认值。断言用**当前**入口名，改名时这里跟着红。
  assert.match(body, /getServiceOptional<RequestFetcher>\(HOST_NETWORK_FETCH\)/, '必须走物理跳，不用策略层')
  assert.match(body, /canvasApiBase\(\)/, '必须拼宿主传入的 apiBase（前缀只在一处）')
  assert.match(body, /Accept: 'application\/json'/, '带 Accept: application/json')
  assert.match(body, /cache: 'no-store'/, '路由表随装配变化，不能吃缓存')
  assert.doesNotMatch(body, /Authorization/, '文档端点不鉴权，读取路径不带令牌')
  assert.doesNotMatch(body, /tenant-id/i, '读取路径不带租户头')
  assert.match(body, /response\.json\(\)/, '返回裸 JSON（策略层才拆信封）')
  assert.match(body, /OPENAPI_DOCS_PATH/, '路径来自常量，不在调用点重写')
})

test('组态工作台把 fetchOpenApi 接到那个读取口，而不是策略层客户端', async () => {
  const panel = readFileSync(
    new URL('../../scada-ui/frontend/workspace/WorkshopPanel.vue', import.meta.url),
    'utf8'
  )
  assert.match(panel, /fetchOpenApi: \(\) => fetchOpenApiDocument\(\)/)
  // 旧写法必须消失：`canvasRequest().get(...)` 在这里读不了裸文档。
  assert.doesNotMatch(
    panel,
    /fetchOpenApi: \(\) => canvasRequest\(\)/,
    'get(OPENAPI_DOCS_PATH) 会抛「API 响应缺少业务状态码 code。」'
  )
})

test('端点路径常量与后端旁路发布的那一条逐字相同', () => {
  const httpSource = readFileSync(new URL('../frontend/api/http.ts', import.meta.url), 'utf8')
  assert.match(httpSource, /export const OPENAPI_DOCS_PATH = '\/studio\/api\/openapi\/v3\/api-docs'/)
  // 后端那条是 `${apiPrefix}/studio/api/openapi/v3/api-docs`：前缀由 apiBase 补，
  // 常量里不能自带 `/admin-api`（否则会拼成 `/admin-api/admin-api/...`）。
  assert.doesNotMatch(httpSource, /OPENAPI_DOCS_PATH = '\/admin-api/)
})
