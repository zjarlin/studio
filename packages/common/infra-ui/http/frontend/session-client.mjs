import { treaty } from '@elysiajs/eden'
import { parseRequest } from './session-request.mjs'
// 租户头名从平台线协议取，不在这里写字面量：入站侧（`system-auth` 的 `parseTenantHeaders`）
// 读的是同一个符号。两边各写一遍的症状是**所有人静默落到默认租户** —— 请求 200，
// 查到的却是别的租户的数据，两边的测试还各写一份字面量、互相通过。
import {
  isSuccessCode,
  TENANT_HEADER,
  VISIT_TENANT_HEADER
} from '@zjarlin/platform-http-contract/shared'
import {
  parseJsonPreservingIntegers,
  stringifyJsonPreservingIntegers
} from '@zjarlin/json-kit/shared'

/**
 * 是否是旧协议的业务信封 `{ code, msg, data }`。
 *
 * 不能只看「有 `code` 字段」：运行期 CRUD 的元数据响应本身就带一个字符串
 * `code`（`system_role` / `system_user`），那是资源标识，不是业务码。按旧判据
 * 会把整份元数据当成失败信封，页面显示「API 业务错误：system_role」。
 *
 * 判据收窄到三类：
 * - `code` 是成功码、数字或纯数字字符串（旧协议业务码都是数字）；
 * - 有 `msg` / `message` 字段（错误信封的文案位）；
 * - 有 `data` 字段（成功信封的数据位）。
 *
 * 三者都不满足时，`code` 只是普通业务字段，原样返回。
 */
function isLegacyEnvelope(payload) {
  if (!payload || typeof payload !== 'object' || !Object.hasOwn(payload, 'code')) {
    return false
  }
  const code = payload.code
  return isSuccessCode(code)
    || typeof code === 'number'
    || (typeof code === 'string' && /^\d+$/.test(code))
    || Object.hasOwn(payload, 'msg')
    || Object.hasOwn(payload, 'message')
    || Object.hasOwn(payload, 'data')
}

export function createRequestClient({
  mode,
  apiBase,
  session,
  demo,
  refreshSession,
  /**
   * 「请求被租户边界挡下」时先自愈再重放的判据。
   *
   * 判据由认证宿主注入：请求头 `tenant-id` 与令牌里的 `tenantId` 不等时，
   * 后端会回 `403 您无权访问该租户的数据`。不判错误文案，因为文案会随实现漂。
   *
   * 可以注入替换是为了让用例能造一个**不解析 JWT** 的分叉场景（也便于宿主换成
   * 别的判据），正常装配不需要传。
   */
  tenantDrifted = () => false,
  fetcher = globalThis.fetch
}) {
  if (!['demo', 'api'].includes(mode)) {
    throw new Error('dataMode 必须为 demo 或 api。')
  }
  // 无感刷新令牌：并发 401 只触发一次刷新，其余请求等待同一 Promise。
  let refreshing
  const refreshOnce = () => {
    if (!refreshSession) {
      return Promise.resolve(false)
    }
    if (!refreshing) {
      refreshing = Promise.resolve()
        .then(() => refreshSession())
        .then((value) => value !== false)
        .catch(() => false)
        .finally(() => {
          refreshing = undefined
        })
    }
    return refreshing
  }
  /**
   * 这次请求是否由演示数据路由直接应答。
   *
   * 登录、菜单元数据、验证码与个人资料在演示模式下也必须打真实后端。
   * `send`、`decode` 与 `raw` 共用这一条判据：三处各写一遍的话，demo 下的
   * `raw` 会把演示数据当成 `{code,data,msg}` 信封去解，顶层恰好有 `code`
   * 字段的集合会被错误改写。
   */
  const servedByDemo = (options) => {
    if (mode !== 'demo') return false
    const { path } = parseRequest(options)
    const accountPath = path.replace(/^\/+/, '')
    const requiresApi =
      options.mode === 'api' ||
      accountPath.startsWith('system/auth/') ||
      accountPath.startsWith('system/menu/metadata/') ||
      accountPath.startsWith('system/captcha/') ||
      accountPath.startsWith('system/user/profile/')
    return !requiresApi
  }

  /**
   * 旧宿主仍返回 `{code,data,msg}`，而 Eden 只按 HTTP 状态判成败。
   *
   * 在策略层统一把信封转成「HTTP 状态 + 裸正文」：成功码返回 data，
   * 业务 401/403/其它错误保留为对应 HTTP 状态，Eden 因此能进入 error 分支。
   * 业务码不只用于映射状态，还交回给 `raw`：HTTP 200 + code=401/403 同样
   * 要复用刷新与租户分叉自愈，不能因为外层状态是 200 就跳过。
   */
  const unwrapEnvelope = async (response) => {
    if (response.status === 204) return { response }
    const contentType = response.headers.get('content-type') || ''
    if (!contentType.includes('json')) return { response }
    const text = await response.text()
    if (text.length === 0) return { response }
    const payload = parseJsonPreservingIntegers(text)
    if (!isLegacyEnvelope(payload)) {
      return {
        response: new Response(text, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers
        })
      }
    }
    const code = Number(payload.code)
    if (isSuccessCode(payload.code)) {
      const body = payload.data === undefined ? null : payload.data
      return {
        code,
        response: new Response(body === null ? 'null' : stringifyJsonPreservingIntegers(body), {
          status: response.status,
          headers: { 'Content-Type': 'application/json' }
        })
      }
    }
    const status = code === 401 ? 401 : code === 403 ? 403 : 400
    return {
      code,
      message: payload.msg || payload.message || `API 业务错误：${payload.code}`,
      response: new Response(JSON.stringify({
        code: payload.code,
        msg: payload.msg || payload.message || `API 业务错误：${payload.code}`
      }), {
        status,
        headers: { 'Content-Type': 'application/json' }
      })
    }
  }

  /**
   * 策略层的最底层入口：完成 URL 拼接、鉴权、租户头与 401/403 自愈后，
   * 原样返回最终的 HTTP `Response`。
   *
   * 旧 `get/post/...` 在 `decode` 里继续把响应解成业务信封；Eden 需要自己决定
   * 「HTTP 状态 + 正文」，所以复用同一个状态机先交出 Response，而不是另写一套
   * 刷新逻辑。
   */
  const send = async (method, options, retried = false, raw = false) => {
    const { path, params } = parseRequest(options)
    if (servedByDemo(options)) {
      const result = await demo.request(method, options)
      return Response.json(result)
    }
    if (!apiBase) {
      throw new Error('API 模式需要配置 apiBase。')
    }
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value == null || value === '') {
        continue
      }
      const values = Array.isArray(value) ? value : [value]
      values.forEach((item) => query.append(key, String(item)))
    }
    const suffix = query.toString()
    const url = `${apiBase.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}${suffix ? `?${suffix}` : ''}`
    const credentials = session()
    const headers = new Headers(options.headers)
    if (credentials.accessToken) {
      headers.set('Authorization', `Bearer ${credentials.accessToken}`)
    }
    if (credentials.tenantId != null && credentials.tenantId !== '') {
      headers.set(TENANT_HEADER, String(credentials.tenantId))
    }
    // 被访问租户：租户是唯一的数据隔离维度。缺省为会话租户，
    // 有切换器时由 `TenantSelect` 写入 session（后端按权限校验，超管才能跨）。
    const visitTenantId = credentials.visitTenantId ?? credentials.tenantId
    if (visitTenantId != null && visitTenantId !== '') {
      headers.set(VISIT_TENANT_HEADER, String(visitTenantId))
    }
    let body
    if (typeof options.rawBody === 'string') {
      body = options.rawBody
      if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
    } else if (!['GET', 'HEAD'].includes(method) && options.data != null) {
      if (options.data instanceof FormData) {
        body = options.data
        headers.delete('Content-Type')
      } else {
        // 保真序列化：事件阈值的 19 位整数原文由解析旁表承载，普通 `JSON.stringify`
        // 会把 `9007199254740993` 写成相邻 double。普通请求的字节输出不变。
        body = stringifyJsonPreservingIntegers(options.data)
        headers.set('Content-Type', 'application/json')
      }
    }
    const response = await fetcher(url, { method, headers, body, signal: options.signal })
    if (!response.ok) {
      // 访问令牌过期时先尝试刷新并原样重放；刷新失败或已重试过才抛出。
      if (response.status === 401 && !retried) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          return send(method, options, true, raw)
        }
        throw Object.assign(new Error(`API 请求失败（HTTP ${response.status}）。`), {
          status: response.status
        })
      }
      // 403 也可能是「会话租户与令牌租户分叉」：后端一律回 `403 您无权访问该租户的数据`。
      // 判定与 401 同一处置 —— 续期一次（服务端按库里的当前租户重新签发），
      // 新令牌的 `tenantId` 会把会话租户带回正确值，然后原样重放。
      //
      // 续期成功后还要再用**新的会话**判一次分叉：刷新接口是匿名端点，会话租户与令牌
      // 租户都仍可能是旧值，此时重放一次照样 403。判定为「已知是分叉但没救回来」时
      // 不打重放，直接抛给策略层（那里会清会话 → 回登录页），否则就是每页两条同样的
      // 红条 + 一次白跑的往返。两个会话快照用 `sessionTenantDrifted` 同一判据比较。
      if (response.status === 403 && !retried && tenantDrifted(credentials)) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          const next = session()
          if (!tenantDrifted(next)) {
            return send(method, options, true, raw)
          }
          throw Object.assign(new Error(`API 请求失败（HTTP ${response.status}）。`), {
            status: response.status,
            tenantDrift: true
          })
        }
      }
      // raw 调用方（Eden）需要看到最终状态自己决定 error；旧调用方仍按原契约抛错。
      if (raw) {
        return response
      }
      throw Object.assign(new Error(`API 请求失败（HTTP ${response.status}）。`), {
        status: response.status
      })
    }
    return response
  }

  /**
   * 旧调用方的返回形态：解业务信封并保留既有的刷新 / 租户分叉语义。
   *
   * HTTP 层面的 401/403 已经由 `send` 自愈过；这里处理的是「HTTP 200 + 业务码
   * 401/403」——后端兼容层仍可能把状态放进信封。重放同样回到 `send`，不会复制
   * 刷新状态机。
   */
  const decode = async (method, options, kind = 'json', retried = false) => {
    if (servedByDemo(options)) {
      const result = await demo.request(method, options)
      return kind === 'upload' ? { code: 0, data: result } : result
    }
    const response = await send(method, options)
    const credentials = session()
    if (response.status === 204) {
      return kind === 'upload' ? { code: 0, data: null } : null
    }
    const contentType = response.headers.get('content-type') || ''
    if (kind === 'download' && !contentType.includes('json')) {
      return response.blob()
    }
    const text = await response.text()
    // 保真解析：响应里的数字仍是 `number`，超过安全整数的原文记进旁表。
    // 页面快照再经保真序列化回写，才能把 19 位事件阈值原样带回后端。
    // 空正文保持 `response.json()` 的报错行为（204 已在上面单独处理），
    // 不能把协议层的空响应静默当成 `null` 数据。
    const payload = text.length === 0 ? JSON.parse(text) : parseJsonPreservingIntegers(text)
    if (kind === 'original') {
      return payload
    }
    if (!isLegacyEnvelope(payload)) {
      // 官方 Elysia 成功响应就是业务 JSON，不再要求 {code,data,msg}。
      if (response.status >= 200 && response.status < 300) {
        return kind === 'upload' ? { code: 0, data: payload } : payload
      }
      const message = payload && typeof payload === 'object'
        ? (payload.message || payload.msg || `API 请求失败（HTTP ${response.status}）。`)
        : `API 请求失败（HTTP ${response.status}）。`
      throw Object.assign(new Error(String(message)), {
        status: response.status,
        ...(payload && typeof payload === 'object' && payload.code !== undefined ? { code: payload.code } : {})
      })
    }
    if (!isSuccessCode(payload.code)) {
      if (Number(payload.code) === 401 && !retried) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          return decode(method, options, kind, true)
        }
      }
      // 与上面 HTTP 403 同一条：业务信封里的 403 也可能是租户分叉。先续期，换到
      // 「按库里当前租户签发」的新令牌再重放；续期没换到新会话时抛带 `tenantDrift`
      // 的错（策略层据此清会话），换到了才重放 —— 同上，避免每页两条同样的红条。
      if (Number(payload.code) === 403 && !retried && tenantDrifted(credentials)) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          const next = session()
          if (!tenantDrifted(next)) {
            return decode(method, options, kind, true)
          }
          throw Object.assign(
            new Error(payload.msg || payload.message || `API 业务错误：${payload.code}`),
            { code: payload.code, tenantDrift: true }
          )
        }
      }
      throw Object.assign(
        new Error(payload.msg || payload.message || `API 业务错误：${payload.code}`),
        { code: payload.code }
      )
    }
    if (kind === 'download') {
      throw new Error('API 未返回可下载的文件。')
    }
    return kind === 'upload' ? payload : payload.data
  }

  /**
   * Eden 等新客户端的入口：在 `send` 完成后把旧信封归一成 HTTP + 裸正文。
   *
   * 不放进 `send`：旧 `get/post` 的 `decode` 必须自己读响应正文，提前消费会让
   * 所有业务请求都退化成「缺少 code」。两条路径共享鉴权、租户头与刷新状态机，
   * 只有返回形态不同。
   *
   * 会话失败（401、租户分叉 403）必须在**这里抛出**：宿主策略层只 catch 到带
   * `status` / `tenantDrift` 的错误才会清会话并跳登录页；交回一个 401 `Response`
   * 会让 Eden 页面停在原地，每个请求再刷一条红条。业务失败（如真的没权限）
   * 仍按 Eden 的 `error` 分支返回，由页面展示具体原因。
   */
  const rawRequest = async (options, retried = false) => {
    const method = (options.method ?? 'GET').toUpperCase()
    // 演示数据直接就是模型，没有信封可解；原样交回 JSON 响应。
    if (servedByDemo(options)) {
      return send(method, options, retried, true)
    }
    const credentials = session()
    // raw 自己需要看到最终 HTTP 状态；否则刷新失败后的 401 会被旧调用方的抛错截走。
    const response = await send(method, options, retried, true)
    const normalized = await unwrapEnvelope(response)
    // HTTP 200 信封里的 401/403 与真实 HTTP 状态走同一条自愈路径：旧后端把
    // 大多数拒绝放在 body.code 里，只看 response.status 会让页面直接报错。
    const failureCode = normalized.code ?? normalized.response.status
    const message = normalized.message ?? `API 请求失败（HTTP ${normalized.response.status}）。`

    if (!isSuccessCode(failureCode) && failureCode === 401) {
      if (!retried && (await refreshOnce())) {
        return rawRequest(options, true)
      }
      throw Object.assign(new Error(message), { status: 401, code: normalized.code })
    }
    if (!isSuccessCode(failureCode) && failureCode === 403 && tenantDrifted(credentials)) {
      if (!retried && (await refreshOnce())) {
        if (!tenantDrifted(session())) {
          return rawRequest(options, true)
        }
        throw Object.assign(new Error(message), {
          status: normalized.response.status,
          code: normalized.code,
          tenantDrift: true
        })
      }
      throw Object.assign(new Error(message), {
        status: normalized.response.status,
        code: normalized.code,
        tenantDrift: true
      })
    }
    return normalized.response
  }

  const request = (method, options, kind) => decode(method, options, kind)

  /**
   * JSON 业务调用走 Eden Treaty。
   *
   * 路径、方法和查询串由 treaty 拼出来；鉴权、租户头和 401 刷新仍只经过 `send`，
   * 不另写一套。下载、上传和原始信封不进这条通道。
   */
  const eden = treaty('http://eden.local', {
    fetcher: async (url, init) => {
      const parsed = new URL(url)
      const method = (init?.method ?? 'GET').toUpperCase()
      try {
        const response = await send(method, {
          url: `${parsed.pathname}${parsed.search}`,
          rawBody: typeof init?.body === 'string' ? init.body : undefined,
          headers: init?.headers,
          signal: init?.signal
        }, false, true)
        // 用字节交回，避免 Eden 自己 JSON.parse 把超安全整数舍掉。
        return new Response(await response.arrayBuffer(), {
          status: response.status,
          headers: { 'content-type': 'application/octet-stream' }
        })
      } catch (error) {
        const status = Number(error?.status) || 500
        return Response.json({
          message: error instanceof Error ? error.message : '请求失败',
          code: error?.code
        }, { status })
      }
    }
  })

  const edenJson = async (method, options, retried = false) => {
    if (servedByDemo(options)) return decode(method, options)
    const { path, params } = parseRequest(options)
    const node = path.split('/').filter(Boolean).reduce((current, part) => current[part], eden)
    const verb = method.toLowerCase()
    if (typeof node?.[verb] !== 'function') {
      throw new Error(`Eden 没有 ${method} ${path}`)
    }
    const body = options.data == null
      ? undefined
      : typeof options.data === 'string'
        ? options.data
        : stringifyJsonPreservingIntegers(options.data)
    // Eden 对字符串 body 默认标成 `text/plain`；本入口的 body 始终是 JSON 文本
    // （对象已经过保真序列化）。严格 `receiveJsonBody` 的端点会因此回
    // `400 请求体缺失、格式错误或 Content-Type 不受支持`。调用方显式给出的
    // Content-Type 仍优先，只有缺省时才补 `application/json`。
    //
    // 这里必须传**普通对象**而不是 `Headers`：Eden 在写入 text/plain 之后
    // 只从 `d.headers['content-type']` 做最后一次覆盖，`Headers` 实例取不到
    // 这个下标。转换同时把调用方请求头（如登录租户头）真正透传下去。
    const requestHeaders = Object.fromEntries(new Headers(options.headers).entries())
    if (body !== undefined && requestHeaders['content-type'] === undefined) {
      requestHeaders['content-type'] = 'application/json'
    }
    let result
    try {
      // Eden treaty 的 query 位置随方法不同：GET 的 query 在**第一个**参数里；
      // DELETE / PUT / POST 的第一个参数是请求体，query / headers 在**第二个**参数。
      // 把 `{ query, headers }` 误当第一个参数时，它们会被序列化成 JSON 请求体，
      // URL 上反而没有 `?id=` —— 后端报「请求参数 id 不能为空」。
      // 无 body 的 POST / PUT / DELETE 也要显式占用第一个参数（传 `undefined`）：
      // 只传 `{ query }` 会被 Eden 当成请求体或直接忽略，查询串同样丢失。
      result = method === 'GET'
        ? await node[verb]({ query: params, headers: requestHeaders })
        : method === 'DELETE'
          ? await node[verb](body, { query: params, headers: requestHeaders })
          : body === undefined
            ? await node[verb](undefined, { query: params, headers: requestHeaders })
            : await node[verb](body, { query: params, headers: requestHeaders })
    } catch (error) {
      const decoded = decodeEdenValue(error?.value)
      const code = decoded?.code ?? error?.code
      throw Object.assign(new Error(edenMessage(decoded ?? error)), {
        status: error?.status ?? decoded?.status,
        ...(code === undefined ? {} : { code })
      })
    }
    if (result?.error != null) {
      throw Object.assign(new Error(edenMessage(result.error)), {
        status: result.status ?? result.error?.status,
        code: result.error?.value?.code ?? result.error?.code
      })
    }
    const data = decodeEdenValue(result?.data)
    if (isLegacyEnvelope(data)) {
      if (isSuccessCode(data.code)) return data.data
      if (Number(data.code) === 401 && !retried && (await refreshOnce())) {
        return edenJson(method, options, true)
      }
      if (Number(data.code) === 403 && !retried && tenantDrifted(session())) {
        const refreshed = await refreshOnce()
        if (refreshed) {
          if (!tenantDrifted(session())) return edenJson(method, options, true)
          throw Object.assign(new Error(data.msg || data.message || `API 业务错误：${data.code}`), {
            code: data.code,
            tenantDrift: true
          })
        }
      }
      throw Object.assign(new Error(data.msg || data.message || `API 业务错误：${data.code}`), {
        code: data.code
      })
    }
    return data
  }

  return {
    get: (options) => edenJson('GET', options),
    post: (options) => edenJson('POST', options),
    postOriginal: (options) => request('POST', options, 'original'),
    put: (options) => edenJson('PUT', options),
    delete: (options) => edenJson('DELETE', options),
    download: (options) => request('GET', options, 'download'),
    upload: (options) => request('POST', options, 'upload'),
    raw: (options) => rawRequest(options)
  }
}


function decodeEdenValue(value) {
  if (value instanceof ArrayBuffer) {
    const text = new TextDecoder().decode(value)
    if (text.length === 0) return null
    return parseJsonPreservingIntegers(text)
  }
  return value
}

function edenMessage(error) {
  const value = error?.value instanceof ArrayBuffer ? decodeEdenValue(error.value) : (error?.value ?? error)
  if (value && typeof value === 'object') {
    if (typeof value.msg === 'string' && value.msg !== '') return value.msg
    if (typeof value.message === 'string' && value.message !== '') return value.message
  }
  if (typeof value === 'string' && value !== '') return value
  return '请求失败'
}
