// 接口调用逻辑的执行器：作者写的 TypeScript 在 opaque-origin iframe 里跑。
//
// 三个边界（缺一条就等于把宿主窗口交给作者代码）：
// 1. `sandbox="allow-scripts"`，**不带** `allow-same-origin`：文档源是 opaque origin，
//    `localStorage` / `document.cookie` / 宿主 `window` 都拿不到；
// 2. 文档 CSP `default-src 'none'`：不能发请求、不能加载任何外部资源，
//    接口调用只能回到父页面的 `invoke` 端口（后端白名单/凭据/超时还在后端）；
// 3. 只会话：父页面按 `frame.contentWindow === event.source` 认消息，
//    回复一律带 `requestId`/`callId`，没有配对的回复直接丢弃。
//
// 编译（去掉类型）不在沙箱里做：宿主注入 `compile`（组态宿主用 typescript.transpileModule），
// 沙箱只接收编译后的 JS，包本身不绑定 TypeScript 版本。
import {
  LOGIC_CHANNEL,
  LOGIC_MAX_CALLS,
  LOGIC_RESULT_MAX_BYTES,
  LOGIC_TIMEOUT,
  isApiCode,
  isLogicId,
  logicCallArguments,
  logicResultVariables
} from './logic.mjs'

/** 沙箱文档的 CSP：除内联脚本外全部关掉，`unsafe-eval` 只给 `new Function` 用。 */
export const LOGIC_CSP =
  "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; base-uri 'none'; form-action 'none'"

/** 一次取值里最多同时跑几段逻辑：轮询周期内跑太多只会互相拖慢。 */
const MAX_PENDING = 8

/**
 * 沙箱文档。`ready` 在脚本求值后自己发出来：`srcdoc` 也会触发 `load`，
 * 但那一刻作者脚本还不一定跑完，靠 load 会让首次调用丢消息。
 * 导出是为了能在 Node 里直接断言 CSP 与握手，不必开浏览器。
 */
export function logicDocument(channel = LOGIC_CHANNEL) {
  const config = JSON.stringify({
    channel,
    maxCalls: LOGIC_MAX_CALLS,
    resultMax: LOGIC_RESULT_MAX_BYTES
  })
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${LOGIC_CSP}">` +
    '</head><body><script>' +
    sandboxScript(config) +
    '</script></body></html>'
  )
}

/**
 * iframe 内的引导脚本。写成字符串是因为它要整段塞进 `srcdoc`；
 * 里面不放任何宿主状态，`config` 只有通道名与上限，读出来也拿不到宿主信息。
 */
function sandboxScript(config) {
  return `(function () {
  'use strict'
  var config = ${config}
  var CHANNEL = config.channel
  var seq = 0
  var runs = Object.create(null)
  var calls = Object.create(null)

  function post(message) {
    try { parent.postMessage(message, '*') } catch (error) {}
  }

  function send(value) {
    if (value === undefined) return 'null'
    return JSON.stringify(value)
  }

  function reason(error) {
    return error && error.message ? String(error.message) : String(error)
  }

  function settle(run, ok, payload) {
    if (run.done) return
    run.done = true
    delete runs[run.id]
    if (ok) post({ channel: CHANNEL, kind: 'result', requestId: run.id, ok: true, variables: payload.variables, logs: payload.logs })
    else post({ channel: CHANNEL, kind: 'result', requestId: run.id, ok: false, error: String(payload) })
  }

  function execute(message) {
    var run = { id: message.requestId, done: false, calls: 0, logs: [] }
    runs[run.id] = run
    var input
    try { input = JSON.parse(message.input || 'null') } catch (error) { input = null }

    function log() {
      if (run.logs.length >= 20) return
      var line = []
      for (var index = 0; index < arguments.length; index += 1) {
        var item = arguments[index]
        try { line.push(typeof item === 'string' ? item : JSON.stringify(item)) } catch (error) { line.push(String(item)) }
      }
      run.logs.push(line.join(' ').slice(0, 500))
    }

    function api(code, variables) {
      return new Promise(function (resolve, reject) {
        if (run.done) { reject(new Error('逻辑已结束，不能再调用接口')); return }
        if (run.calls >= config.maxCalls) { reject(new Error('一次取值最多调用 ' + config.maxCalls + ' 次接口')); return }
        run.calls += 1
        var callId = 'c' + (seq += 1)
        calls[callId] = { resolve: resolve, reject: reject }
        var payload = '{}'
        try { payload = send(variables === undefined ? {} : variables) } catch (error) {
          delete calls[callId]
          reject(new Error('api 的变量必须是可序列化为 JSON 的对象'))
          return
        }
        post({ channel: CHANNEL, kind: 'api', requestId: run.id, callId: callId, code: code, variables: payload })
      })
    }

    var factory
    try {
      // 作者代码是一段 async 函数体：可以直接 \`return\`，也可以 \`await\`。
      factory = new Function('input', 'api', 'log', '"use strict";return (async function () {\\n' + message.code + '\\n}).call(undefined)')
    } catch (error) {
      settle(run, false, '调用逻辑编译失败：' + reason(error))
      return
    }
    var pending
    try { pending = factory(input, api, log) } catch (error) { settle(run, false, reason(error)); return }
    Promise.resolve(pending).then(function (value) {
      var variables
      try { variables = send(value) } catch (error) { settle(run, false, '调用逻辑的返回值不能序列化为 JSON'); return }
      if (typeof variables !== 'string') { settle(run, false, '调用逻辑的返回值不能序列化为 JSON'); return }
      if (variables.length > config.resultMax) { settle(run, false, '调用逻辑的返回值超过 64 KiB'); return }
      settle(run, true, { variables: variables, logs: run.logs })
    }, function (error) { settle(run, false, reason(error)) })
  }

  addEventListener('message', function (event) {
    var data = event.data
    if (!data || data.channel !== CHANNEL) return
    if (data.kind === 'run') { execute(data); return }
    if (data.kind === 'cancel') {
      var run = runs[data.requestId]
      if (run) { run.done = true; delete runs[data.requestId] }
      return
    }
    if (data.kind === 'api-result') {
      var call = calls[data.callId]
      if (!call) return
      delete calls[data.callId]
      if (!data.ok) { call.reject(new Error(String(data.error || '接口调用失败'))); return }
      var value
      try { value = JSON.parse(data.value) } catch (error) { call.reject(new Error('接口响应不是合法 JSON')); return }
      call.resolve(value)
    }
  })

  post({ channel: CHANNEL, kind: 'ready' })
})()`
}

/**
 * 执行器：懒建一个隐藏 iframe，之后复用（每次取值重建 iframe 会丢首帧握手、也慢）。
 *
 * @param {object} options
 * @param {(source: string) => string | Promise<string>} options.compile 源码 → 编译后的 JS
 * @param {(code: string, variables: Record<string, unknown>) => Promise<unknown>} options.invoke `api()` 的落点
 * @param {Document} [options.document] 宿主文档（测试或嵌入场景可换）
 * @param {number} [options.timeout] 单次执行时限
 */
export function createLogicRunner(options) {
  const compile = options.compile
  const invoke = options.invoke
  const timeout = Number.isFinite(options.timeout) ? options.timeout : LOGIC_TIMEOUT
  const host = options.document ?? (typeof document === 'undefined' ? undefined : document)
  const channel = options.channel ?? LOGIC_CHANNEL
  const runs = new Map()
  let frame
  let listener
  let sequence = 0
  let disposed = false
  let readyResolve
  const ready = new Promise((resolve) => {
    readyResolve = resolve
  })

  function post(message) {
    const target = frame?.contentWindow
    if (!target) return
    try {
      target.postMessage(message, '*')
    } catch (error) {
      // 文档正在卸载：等待方会由超时兜底，这里不额外抛。
      console.warn('[api-logic] 沙箱回复无法送达', error)
    }
  }

  function ensureFrame() {
    if (frame || disposed || !host?.body) return frame
    frame = host.createElement('iframe')
    // 沙箱属性必须在设 srcdoc 之前落地：迟一步文档就已经按普通同源页加载了。
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.setAttribute('referrerpolicy', 'no-referrer')
    frame.setAttribute('aria-hidden', 'true')
    frame.setAttribute('tabindex', '-1')
    frame.style.display = 'none'
    frame.srcdoc = logicDocument(channel)
    listener = (event) => handle(event)
    host.defaultView?.addEventListener('message', listener)
    host.body.appendChild(frame)
    return frame
  }

  function handle(event) {
    if (!frame || event.source !== frame.contentWindow) return
    const data = event.data
    if (!data || data.channel !== channel) return
    const kind = String(data.kind ?? '')
    if (kind === 'ready') {
      readyResolve?.()
      return
    }
    if (kind === 'api') {
      void answer(data)
      return
    }
    if (kind === 'result') finish(data)
  }

  /** `api()` 一次往返：标识/payload 一律复核，超量或形状不对回错误而不是瞎发请求。 */
  async function answer(data) {
    const entry = runs.get(data.requestId)
    const callId = data.callId
    const reply = (payload) =>
      post({ channel, kind: 'api-result', requestId: data.requestId, callId, ...payload })
    if (!entry || !isLogicId(callId)) return
    if (entry.calls >= LOGIC_MAX_CALLS) {
      reply({ ok: false, error: `一次取值最多调用 ${LOGIC_MAX_CALLS} 次接口` })
      return
    }
    entry.calls += 1
    try {
      if (!isApiCode(data.code)) throw new Error('api 的第一个参数需要接口标识')
      let variables
      try {
        variables = JSON.parse(typeof data.variables === 'string' ? data.variables : '{}')
      } catch {
        throw new Error('api 的变量必须是可序列化为 JSON 的对象')
      }
      const checked = logicCallArguments(data.code, variables)
      const value = await invoker()(data.code, checked)
      reply({ ok: true, value: JSON.stringify(value === undefined ? null : value) })
    } catch (error) {
      reply({ ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  function invoker() {
    const current = typeof invoke === 'function' ? invoke : undefined
    if (!current) throw new Error('当前宿主不允许调用逻辑里的接口')
    return current
  }

  function finish(data) {
    const entry = runs.get(data.requestId)
    if (!entry) return
    runs.delete(data.requestId)
    clearTimeout(entry.timer)
    entry.controller.signal.removeEventListener('abort', entry.abort)
    if (!data.ok) {
      entry.reject(new Error(String(data.error || '调用逻辑执行失败')))
      return
    }
    try {
      const variables = logicResultVariables(data.variables)
      entry.resolve({
        variables,
        logs: Array.isArray(data.logs) ? data.logs.slice(0, 20).map((line) => String(line).slice(0, 500)) : []
      })
    } catch (error) {
      entry.reject(error instanceof Error ? error : new Error(String(error)))
    }
  }

  /**
   * 编译一遍源码，不出错就返回 undefined。保存前用它拦住语法错误：
   * 存下去跑不起来的逻辑，等于让每个引用它的图元轮流报错。
   */
  async function prepare(source) {
    await compile(source)
  }

  /**
   * 跑一次逻辑。`input` 只做结构化序列化（Vue 的响应式代理过不了 postMessage）。
   * @returns {Promise<{ variables: Record<string, unknown>, logs: string[] }>}
   */
  async function run(source, input, runOptions = {}) {
    if (disposed) throw new Error('调用逻辑执行器已释放')
    const code = await compile(source)
    if (typeof code !== 'string' || !code.trim()) throw new Error('调用逻辑编译后没有代码')
    if (runs.size >= MAX_PENDING) throw new Error('同时执行的调用逻辑过多')
    ensureFrame()
    await ready
    if (disposed || !frame) throw new Error('调用逻辑执行器已释放')
    const requestId = 'r' + (sequence += 1)
    const controller = new AbortController()
    const abort = () => {
      post({ channel, kind: 'cancel', requestId })
      finish({ requestId, ok: false, error: '调用逻辑已取消' })
    }
    runOptions.signal?.addEventListener('abort', abort, { once: true })
    if (runOptions.signal?.aborted) abort()
    const timer = setTimeout(() => {
      post({ channel, kind: 'cancel', requestId })
      finish({ requestId, ok: false, error: '调用逻辑执行超时' })
    }, Number.isFinite(runOptions.timeout) ? runOptions.timeout : timeout)
    return new Promise((resolve, reject) => {
      runs.set(requestId, {
        calls: 0,
        resolve,
        reject,
        timer,
        controller,
        abort,
        requestId
      })
      let text
      try {
        text = JSON.stringify(input ?? null)
      } catch {
        finish({ requestId, ok: false, error: '调用逻辑的输入不能序列化为 JSON' })
        return
      }
      post({ channel, kind: 'run', requestId, code, input: text })
    })
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const [requestId, entry] of runs) {
      runs.delete(requestId)
      clearTimeout(entry.timer)
      entry.reject(new Error('调用逻辑执行器已释放'))
    }
    if (listener) host?.defaultView?.removeEventListener('message', listener)
    frame?.remove()
    frame = undefined
  }

  return { run, prepare, dispose }
}
