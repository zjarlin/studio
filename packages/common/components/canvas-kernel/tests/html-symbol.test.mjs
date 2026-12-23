import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {
  evaluateHtmlSymbolScript,
  htmlSymbolFragment,
  htmlSymbolScriptVariables,
  htmlSymbolSvgDocument,
  htmlSymbolWarnings,
  renderHtmlSymbol,
  sanitizeHtmlSymbol,
  sanitizeHtmlSymbolLive,
  htmlLiveDocument,
  htmlLiveBridgeScript,
  HTML_LIVE_CSP,
  htmlSymbolPageOf,
  htmlSymbolPageFit,
  htmlSymbolPageStyle,
  htmlSymbolPageBaseStyle,
  htmlSymbolLiveViewport,
  HTML_LIVE_MESSAGE,
  HTML_LIVE_REPLY
} from '../frontend/template/html-symbol.mjs'
import {
  HOST_BUILD_CONFIG_KEYS,
  buildConfigurationSnapshot,
  hostBuildConfiguration,
  requiredBuildConfigKeys
} from '../frontend/template/build-config.mjs'

/** 创建与浏览器 iframe 同形的 VM 宿主，统一记录消息、监听器和定时器。 */
function createLiveBridgeHarness({ buildConfig = {}, storageSnapshot = { local: {}, session: {} }, parentExtra = {} } = {}) {
  const messages = []
  const listeners = new Map()
  const timers = new Map()
  const styles = new Map()
  const styleSetters = []
  let timerSequence = 0
  const parent = {
    ...parentExtra,
    postMessage: value => messages.push(structuredClone(value))
  }
  const style = {
    setProperty: (name, value) => { styles.set(name, value); styleSetters.push([name, value]) },
    removeProperty: name => { styles.delete(name); styleSetters.push([name, null]) }
  }
  const sandbox = {
    parent,
    Blob,
    TextEncoder,
    setTimeout: (callback, delay) => {
      const id = ++timerSequence
      timers.set(id, { callback, delay })
      return id
    },
    clearTimeout: id => timers.delete(id),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    addEventListener() {},
    document: {
      addEventListener() {},
      documentElement: { addEventListener() {} },
      body: { style },
      querySelectorAll: () => []
    }
  }
  sandbox.window = sandbox
  sandbox.addEventListener = () => {}
  sandbox.window.addEventListener = (type, listener) => {
    const bucket = listeners.get(type) ?? []
    bucket.push(listener)
    listeners.set(type, bucket)
  }
  const context = vm.createContext(sandbox)
  vm.runInContext(htmlLiveBridgeScript(buildConfig, storageSnapshot), context)
  return {
    context,
    messages,
    parent,
    styles,
    styleSetters,
    run: code => vm.runInContext(code, context),
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) listener(event)
    },
    receive(data) {
      const event = { source: parent, data: { channel: HTML_LIVE_MESSAGE, ...data } }
      for (const listener of listeners.get('message') ?? []) listener(event)
    }
  }
}

async function flushBridgeMicrotasks() {
  await new Promise(resolve => setImmediate(resolve))
}

test('invokeApi递归脱Proxy，省略对象undefined且保留JSON类型，循环和函数显式拒绝', async () => {
  const messages = [], listeners = []
  const parent = { postMessage: value => messages.push(structuredClone(value)) }
  const context = vm.createContext({
    parent, Blob, setTimeout: () => 1, clearTimeout() {}, addEventListener() {},
    window: { addEventListener: (type, listener) => { if (type === 'message') listeners.push(listener) } },
    document: { addEventListener() {}, documentElement: { addEventListener() {} } }
  })
  vm.runInContext(htmlLiveBridgeScript(), context)
  const result = vm.runInContext(`window.scada.invokeApi('query', new Proxy({params:new Proxy({name:undefined,page:2,active:true,empty:null,tags:['a',undefined],alarmTime:[]},{})},{}))`, context)
  assert.deepEqual(messages[0].variables, { params: { page: 2, active: true, empty: null, tags: ['a', null], alarmTime: [] } })
  for (const listener of listeners) listener({ source: parent, data: { channel: 'scada:html-symbol', kind: 'api-result', requestId: messages[0].requestId, ok: true, value: 'done' } })
  assert.equal(await result, 'done')
  await assert.rejects(vm.runInContext(`(()=>{const value={};value.self=value;return window.scada.invokeApi('query',value)})()`, context), /循环/)
  await assert.rejects(vm.runInContext(`window.scada.invokeApi('query',{callback(){}})`, context), /JSON/)
  assert.equal(messages.length, 1)
})


test('构建配置在作者脚本前冻结注入，并按源码实际引用裁剪白名单键', () => {
  const source = `<script>globalThis.result=[globalThis.scada.buildConfig.VITE_APP_ID,globalThis.scada.buildConfig["VITE_BASE_PATH"],globalThis.scada.buildConfig.VITE_APP_TITLE]</script>`
  const configuration = {
    VITE_APP_ID: 'water-app',
    VITE_BASE_PATH: '/console/',
    VITE_API_BASE: '/admin-api',
    VITE_DATA_MODE: 'api',
    VITE_RUNTIME_CONFIG_PATH: '/system/app-config',
    VITE_APP_TITLE: '水处理 <script>alert(1)</script>',
    VITE_ACCESS_TOKEN: 'must-not-leak'
  }
  assert.deepEqual(requiredBuildConfigKeys(source), ['VITE_APP_ID', 'VITE_BASE_PATH', 'VITE_APP_TITLE'])
  const snapshot = buildConfigurationSnapshot(source, configuration)
  assert.deepEqual(Object.keys(snapshot), ['VITE_APP_ID', 'VITE_BASE_PATH', 'VITE_APP_TITLE'])
  assert.equal(Object.hasOwn(snapshot, 'VITE_ACCESS_TOKEN'), false)
  assert.equal(Object.isFrozen(snapshot), true)

  const live = htmlLiveDocument({ html: source, width: 64, height: 64, buildConfig: configuration })
  assert.match(live.document, /Object\.defineProperty\(scada,'buildConfig',\{value:Object\.freeze\(/u)
  assert.match(live.document, /"VITE_APP_ID":"water-app"/u)
  assert.match(live.document, /\\u003cscript>alert\(1\)\\u003c\/script>/u)
  assert.doesNotMatch(live.document, /VITE_ACCESS_TOKEN|must-not-leak/u)
  const bridge = htmlLiveBridgeScript(snapshot)
  const context = vm.createContext({
    parent: { postMessage() {} }, Blob, setTimeout: () => 1, clearTimeout() {},
    addEventListener() {}, window: { addEventListener() {} },
    document: { addEventListener() {}, documentElement: { addEventListener() {} } }
  })
  vm.runInContext(bridge, context)
  assert.deepEqual(
    JSON.parse(vm.runInContext('JSON.stringify(window.scada.buildConfig)', context)),
    {
      VITE_APP_ID: 'water-app',
      VITE_BASE_PATH: '/console/',
      VITE_APP_TITLE: '水处理 <script>alert(1)</script>'
    }
  )
  assert.equal(vm.runInContext('Object.isFrozen(window.scada.buildConfig)', context), true)
})

test('构建配置整体传入时只注入固定白名单，字符串注释和其他对象不触发', () => {
  const source = `<script>readBuildConfiguration(globalThis.scada.buildConfig)</script>`
  const configuration = {
    VITE_APP_TITLE: '水处理',
    VITE_ACCESS_TOKEN: 'must-not-leak',
    VITE_APP_ID: 'water-app',
    VITE_RUNTIME_CONFIG_PATH: '/system/app-config',
    VITE_BASE_PATH: '/console/',
    VITE_DATA_MODE: 'api',
    VITE_API_BASE: '/admin-api'
  }
  assert.deepEqual(requiredBuildConfigKeys(source), HOST_BUILD_CONFIG_KEYS)
  const snapshot = buildConfigurationSnapshot(source, configuration)
  assert.deepEqual(Object.keys(snapshot), HOST_BUILD_CONFIG_KEYS)
  assert.deepEqual(snapshot, {
    VITE_APP_ID: 'water-app',
    VITE_BASE_PATH: '/console/',
    VITE_API_BASE: '/admin-api',
    VITE_DATA_MODE: 'api',
    VITE_RUNTIME_CONFIG_PATH: '/system/app-config',
    VITE_APP_TITLE: '水处理'
  })
  assert.equal(Object.isFrozen(snapshot), true)

  for (const nonReference of [
    `const text = 'globalThis.scada.buildConfig'`,
    'const text = `globalThis.scada.buildConfig`',
    '// globalThis.scada.buildConfig',
    '/* globalThis.scada.buildConfig */',
    'other.globalThis.scada.buildConfig',
    'globalThis.scada.otherBuildConfig'
  ]) {
    assert.deepEqual(requiredBuildConfigKeys(nonReference), [])
  }
  assert.deepEqual(
    requiredBuildConfigKeys('globalThis.scada.buildConfig.VITE_APP_ID'),
    ['VITE_APP_ID']
  )
  assert.deepEqual(
    requiredBuildConfigKeys('globalThis.scada.buildConfig?.["VITE_APP_TITLE"]'),
    ['VITE_APP_TITLE']
  )
})

test('宿主 appConfig 只生成六个构建键，字符串下标也可被依赖扫描识别', () => {
  const mapping = hostBuildConfiguration({
    appId: 'app', basePath: '/', apiBase: '/admin-api', dataMode: 'api',
    runtimeConfigPath: '/system/app-config', title: '标题', secret: '不可见'
  })
  assert.deepEqual(Object.keys(mapping), [
    'VITE_APP_ID', 'VITE_BASE_PATH', 'VITE_API_BASE',
    'VITE_DATA_MODE', 'VITE_RUNTIME_CONFIG_PATH', 'VITE_APP_TITLE'
  ])
  assert.equal(Object.hasOwn(mapping, 'secret'), false)
  assert.deepEqual(requiredBuildConfigKeys(`globalThis.scada.buildConfig?.["VITE_APP_TITLE"]`), ['VITE_APP_TITLE'])
})

test('取值脚本按行执行并可引用前面的结果', () => {
  const values = evaluateHtmlSymbolScript(
    'temp = value\nstatusText = temp > 80 ? "高温" : "正常"\ncolor = Round(temp, 1);',
    { value: 85.26 }
  )
  assert.deepEqual(values, { temp: 85.26, statusText: '高温', color: 85.3 })
  assert.deepEqual(
    evaluateHtmlSymbolScript('temp = value // 当前读数\nurl = "http://a//b"', { value: 1 }),
    { temp: 1, url: 'http://a//b' }
  )
  assert.deepEqual(htmlSymbolScriptVariables('a = 1\nB = a + 1\nA = 2'), ['a', 'B', 'A'])
})

test('组件事件复用CHANGE并保留代理数据，函数循环和超预算显式拒绝', () => {
  const messages = []
  const context = vm.createContext({
    parent: { postMessage: value => messages.push(structuredClone(value)) }, Blob,
    setTimeout: () => 1, clearTimeout() {}, addEventListener() {}, window: { addEventListener() {} },
    document: { addEventListener() {}, documentElement: { addEventListener() {} } }
  })
  vm.runInContext(htmlLiveBridgeScript(), context)
  vm.runInContext(`window.scada.emitComponent('update:address',[new Proxy({offset:12,enabled:false,optional:undefined},{}),'输入'])`, context)
  assert.equal(messages[0].type, 'CHANGE')
  assert.deepEqual(messages[0].detail, { source: 'component', event: 'update:address', args: [{ offset: 12, enabled: false }, '输入'] })
  for (const source of [
    `window.scada.emitComponent('change',[()=>1])`,
    `(()=>{const value={};value.self=value;window.scada.emitComponent('change',[value])})()`,
    `window.scada.emitComponent('change',['x'.repeat(65537)])`,
    `window.scada.emitComponent('',[])`
  ]) assert.throws(() => vm.runInContext(source, context))
  assert.equal(messages.length, 1)
})

test('iframe 路由确认只接受宿主请求，等待异步守卫并严格回传布尔值', async () => {
  const messages = []
  let listener
  const parent = { postMessage: value => messages.push(structuredClone(value)) }
  const context = vm.createContext({
    parent, Blob, setTimeout: () => 1, clearTimeout() {}, addEventListener() {},
    window: { addEventListener: (type, callback) => { if (type === 'message') listener = callback } },
    document: { addEventListener() {}, documentElement: { addEventListener() {} } }
  })
  vm.runInContext(htmlLiveBridgeScript(), context)
  vm.runInContext(`window.scada.onRouteConfirm(route=>Promise.resolve(route.path!=='/blocked'))`, context)
  const requestData = vm.runInContext(`({
    channel: 'scada:html-symbol',
    kind: 'source-route-confirm-request',
    requestId: 'confirm_test',
    sourceRoute: { name: null, path: '/blocked', fullPath: '/blocked', hash: '', params: {}, query: {} }
  })`, context)
  const request = {
    source: parent,
    data: requestData
  }
  listener(request)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(messages.at(-1).kind, 'source-route-confirm-result')
  assert.equal(messages.at(-1).requestId, 'confirm_test')
  assert.equal(messages.at(-1).confirmed, false)

  listener({ ...request, source: {} })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(messages.filter(message => message.kind === 'source-route-confirm-result').length, 1)

  vm.runInContext(`window.scada.onRouteConfirm(()=>({confirmed:true}))`, context)
  listener({ ...request, data: { ...request.data, requestId: 'confirm_invalid' } })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(messages.at(-1).requestId, 'confirm_invalid')
  assert.equal(messages.at(-1).confirmed, false)
  assert.match(messages.at(-1).error, /布尔值/)
})

test('图元导航消息不再携带可复用的宿主确认票据', async () => {
  const messages = [], listeners = []
  const parent = { postMessage: value => messages.push(structuredClone(value)) }
  const context = vm.createContext({
    parent, Blob, setTimeout: () => 1, clearTimeout() {}, addEventListener() {},
    window: { addEventListener: (type, listener) => { if (type === 'message') listeners.push(listener) } },
    document: { addEventListener() {}, documentElement: { addEventListener() {} } }
  })
  vm.runInContext(htmlLiveBridgeScript(), context)
  const pending = vm.runInContext(`window.scada.navigate('push', '/next')`, context)
  assert.equal(messages[0].kind, 'source-navigate')
  assert.equal(Object.hasOwn(messages[0], 'guardConfirmed'), false)
  for (const listener of listeners) listener({
    source: parent,
    data: { channel: 'scada:html-symbol', kind: 'source-route-result', requestId: messages[0].requestId, accepted: true, route: { path: '/next' } }
  })
  await pending
})

test('Storage facade 只装载宿主裁剪快照，不提升父窗口 Storage 与凭证', () => {
  const harness = createLiveBridgeHarness({
    storageSnapshot: { local: { draft: 'A', access_token: '' }, session: { filter: 'B' } },
    parentExtra: {
      localStorage: { draft: 'parent', secretToken: 'parent-local-token' },
      sessionStorage: { access_token: 'parent-session-token' },
      cookie: 'access_token=parent-cookie-token'
    }
  })
  const state = JSON.parse(harness.run(`JSON.stringify({
    localType: typeof localStorage,
    sessionType: typeof sessionStorage,
    localIsWindow: localStorage === window.localStorage,
    sessionIsWindow: sessionStorage === window.sessionStorage,
    localIsParent: localStorage === parent.localStorage,
    sessionIsParent: sessionStorage === parent.sessionStorage,
    draft: localStorage.getItem('draft'),
    filter: sessionStorage.getItem('filter'),
    secretToken: localStorage.getItem('secretToken'),
    parentToken: sessionStorage.getItem('access_token'),
    emptyToken: localStorage.getItem('access_token'),
    snapshot: scada.storage.snapshot(),
    buildConfigFrozen: Object.isFrozen(scada.buildConfig),
    storageFrozen: Object.isFrozen(scada.storage)
  })`))
  assert.deepEqual(state, {
    localType: 'object',
    sessionType: 'object',
    localIsWindow: true,
    sessionIsWindow: true,
    localIsParent: false,
    sessionIsParent: false,
    draft: 'A',
    filter: 'B',
    secretToken: null,
    parentToken: null,
    emptyToken: '',
    snapshot: { local: { access_token: '', draft: 'A' }, session: { filter: 'B' } },
    buildConfigFrozen: true,
    storageFrozen: true
  })

  harness.run('scada.buildConfig={forged:true};scada.storage={set:function(){return "forged"}}')
  assert.equal(harness.run('typeof scada.storage.set'), 'function')
  assert.equal(harness.run('scada.storage.set === Array.prototype.push'), false)
  assert.equal(harness.run('Object.hasOwn(scada.buildConfig,"forged")'), false)
})

test('Storage facade 的消息不含命名空间，quota 回滚可观察且卸载会取消请求', async () => {
  const harness = createLiveBridgeHarness({
    storageSnapshot: { local: { stable: 'old' }, session: { filter: 'B' } }
  })

  assert.equal(harness.run(`localStorage.setItem('draft','new')`), undefined)
  await flushBridgeMicrotasks()
  let request = harness.messages.at(-1)
  assert.deepEqual(Object.keys(request).sort(), ['area', 'channel', 'key', 'kind', 'method', 'requestId', 'value'])
  assert.equal(request.channel, HTML_LIVE_REPLY)
  assert.equal(request.kind, 'storage-request')
  assert.equal(request.method, 'set')
  assert.equal(request.area, 'local')
  assert.equal(request.key, 'draft')
  assert.equal(request.value, 'new')
  for (const field of ['namespace', 'tenantId', 'documentKey', 'symbolId']) {
    assert.equal(Object.hasOwn(request, field), false)
  }
  harness.receive({ kind: 'storage-result', requestId: request.requestId, ok: true })
  await flushBridgeMicrotasks()
  assert.equal(harness.run(`localStorage.getItem('draft')`), 'new')

  assert.equal(harness.run(`localStorage.removeItem('draft')`), undefined)
  await flushBridgeMicrotasks()
  request = harness.messages.at(-1)
  assert.deepEqual(Object.keys(request).sort(), ['area', 'channel', 'key', 'kind', 'method', 'requestId'])
  assert.equal(request.method, 'remove')
  harness.receive({ kind: 'storage-result', requestId: request.requestId, ok: true })
  await flushBridgeMicrotasks()
  assert.equal(harness.run(`localStorage.getItem('draft')`), null)

  assert.equal(harness.run('sessionStorage.clear()'), undefined)
  await flushBridgeMicrotasks()
  request = harness.messages.at(-1)
  assert.deepEqual(Object.keys(request).sort(), ['area', 'channel', 'kind', 'method', 'requestId'])
  assert.equal(request.method, 'clear')
  harness.receive({ kind: 'storage-result', requestId: request.requestId, ok: true })
  await flushBridgeMicrotasks()
  assert.equal(harness.run('sessionStorage.length'), 0)

  const quota = harness.run(`(()=>{
    window.__storageErrors=[]
    scada.storage.onError(error=>__storageErrors.push(error.message))
    return scada.storage.set('local','stable','new-value')
  })()`)
  await flushBridgeMicrotasks()
  request = harness.messages.at(-1)
  assert.equal(harness.run(`localStorage.getItem('stable')`), 'new-value')
  harness.receive({ kind: 'storage-result', requestId: request.requestId, ok: false, error: 'QuotaExceededError: quota exceeded' })
  await assert.rejects(quota, /quota exceeded/)
  await flushBridgeMicrotasks()
  const errorState = JSON.parse(harness.run(`JSON.stringify({
    stable: localStorage.getItem('stable'),
    lastError: scada.storage.lastError()?.message,
    observed: __storageErrors
  })`))
  assert.deepEqual(errorState, {
    stable: 'old',
    lastError: 'QuotaExceededError: quota exceeded',
    observed: ['QuotaExceededError: quota exceeded']
  })

  assert.throws(() => harness.run(`scada.storage.set('tenant','key','value')`), /区域无效/)
  assert.throws(() => harness.run(`localStorage.setItem('','value')`), /存储键必须/)
  assert.throws(() => harness.run(`localStorage.setItem('key\\u0000tail','value')`), /不能包含 NUL/)
  assert.throws(() => harness.run(`scada.storage.set('local','large','${'x'.repeat(1024 * 1024 + 1)}')`), /1 MiB/)

  const unloaded = harness.run(`scada.storage.set('local','pending','value')`)
  await flushBridgeMicrotasks()
  const pendingRequest = harness.messages.at(-1)
  harness.dispatch('pagehide')
  await assert.rejects(unloaded, /图元已卸载/)
  assert.equal(harness.messages.at(-1).kind, 'storage-cancel')
  assert.equal(harness.messages.at(-1).requestId, pendingRequest.requestId)

  assert.throws(() => htmlLiveBridgeScript({}, { local: [] }), /存储快照必须是对象/)
  assert.throws(
    () => htmlLiveBridgeScript({}, { local: { large: 'x'.repeat(1024 * 1024 + 1) } }),
    /单值不得超过 1 MiB/
  )
})

test('宿主鉴权桥只开放受限快照与切换租户，超时主动取消且父原生 Storage 不穿透', async () => {
  const messages = [], listeners = [], timers = new Map()
  let timerSequence = 0
  const parent = {
    localStorage: { secretToken: 'parent-local-secret' },
    sessionStorage: { secretToken: 'parent-session-secret' },
    cookie: 'access_token=parent-cookie-secret',
    postMessage: value => messages.push(structuredClone(value))
  }
  const context = vm.createContext({
    parent,
    Blob,
    setTimeout: callback => {
      const id = ++timerSequence
      timers.set(id, callback)
      return id
    },
    clearTimeout: id => timers.delete(id),
    addEventListener() {},
    window: { addEventListener: (type, listener) => { if (type === 'message') listeners.push(listener) } },
    document: { addEventListener() {}, documentElement: { addEventListener() {} } }
  })
  vm.runInContext(htmlLiveBridgeScript(), context)

  for (const method of ['getAccessToken', 'localStorage', 'sessionStorage', 'readStorage']) {
    await assert.rejects(vm.runInContext(`window.scada.hostAuth(${JSON.stringify(method)})`, context), /不受支持/)
  }
  assert.equal(messages.length, 0)
  assert.equal(
    vm.runInContext(`[typeof localStorage,typeof sessionStorage,typeof window.localStorage,typeof window.sessionStorage].join(',')`, context),
    'undefined,undefined,object,object'
  )
  assert.equal(vm.runInContext('window.localStorage===parent.localStorage', context), false)
  assert.equal(vm.runInContext('window.sessionStorage===parent.sessionStorage', context), false)

  const snapshot = vm.runInContext(`window.scada.hostAuth('snapshot')`, context)
  assert.equal(messages[0].channel, 'scada:html-symbol:reply')
  assert.equal(messages[0].kind, 'host-auth-request')
  assert.equal(messages[0].method, 'snapshot')
  assert.equal(Object.hasOwn(messages[0], 'accessToken'), false)
  assert.equal(Object.hasOwn(messages[0], 'storage'), false)
  for (const listener of listeners) listener({
    source: parent,
    data: {
      channel: 'scada:html-symbol',
      kind: 'host-auth-result',
      requestId: messages[0].requestId,
      ok: true,
      value: {
        tenantId: 'tenant-1',
        visitTenantId: 'tenant-2',
        hasSession: true,
        sessionRevision: 7,
        canSetVisitTenant: true
      }
    }
  })
  assert.deepEqual(await snapshot, {
    tenantId: 'tenant-1',
    visitTenantId: 'tenant-2',
    hasSession: true,
    sessionRevision: 7,
    canSetVisitTenant: true
  })

  const tenantWrite = vm.runInContext(
    `window.scada.hostAuth('setVisitTenantId', {tenantId:'tenant-3',accessToken:'must-not-leak',storage:{secret:true}})`,
    context
  )
  const tenantRequest = messages.at(-1)
  assert.equal(tenantRequest.kind, 'host-auth-request')
  assert.equal(tenantRequest.method, 'setVisitTenantId')
  assert.deepEqual(Object.keys(tenantRequest).sort(), ['channel', 'kind', 'method', 'requestId', 'tenantId'])
  assert.equal(tenantRequest.tenantId, 'tenant-3')
  for (const listener of listeners) listener({
    source: parent,
    data: {
      channel: 'scada:html-symbol',
      kind: 'host-auth-result',
      requestId: tenantRequest.requestId,
      ok: true,
      value: {
        tenantId: 'tenant-1',
        visitTenantId: 'tenant-3',
        hasSession: true,
        sessionRevision: 8,
        canSetVisitTenant: true
      }
    }
  })
  assert.equal((await tenantWrite).visitTenantId, 'tenant-3')

  const timedOut = vm.runInContext(`window.scada.hostAuth('snapshot')`, context)
  const timeoutRequest = messages.at(-1)
  const timeoutTimer = timers.keys().next().value
  timers.get(timeoutTimer)()
  await assert.rejects(timedOut, /宿主鉴权请求超时/)
  assert.equal(messages.at(-1).kind, 'host-auth-cancel')
  assert.equal(messages.at(-1).requestId, timeoutRequest.requestId)

  const rejected = vm.runInContext(`window.scada.hostAuth('snapshot')`, context)
  const rejectedRequest = messages.at(-1)
  for (const listener of listeners) listener({
    source: parent,
    data: {
      channel: 'scada:html-symbol',
      kind: 'host-auth-result',
      requestId: rejectedRequest.requestId,
      ok: false,
      error: '访客会话已结束'
    }
  })
  await assert.rejects(rejected, /访客会话已结束/)
})

test('取值脚本只接受 name = 表达式，不做任意 JS', () => {
  assert.throws(() => evaluateHtmlSymbolScript('alert(1)', {}), /每行只支持/)
  assert.throws(() => evaluateHtmlSymbolScript('a = nope', {}), /未定义的变量：nope/)
})

test('HTML 插值转义设备读数，脚本结果同样按文本输出', () => {
  const text = renderHtmlSymbol('<b>{{ value }}</b>', { value: '<img onerror=1>' })
  assert.ok(text.includes('&lt;img'))
  const cleaned = sanitizeHtmlSymbol('<b onclick="x()">{{ value }}</b>')
  assert.equal(cleaned.includes('onclick'), false)
})

test('整段 HTML 文档收敛成图元片段，不留外壳与 title 文本', () => {
  const document = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>页面标题</title>
<style>html, body { margin: 0; height: 100vh } .box { width: 100% }</style></head>
<body><main class="box"><p>图元内容</p></main></body></html>`
  const fragment = htmlSymbolFragment(document)
  assert.equal(/<\/?(?:html|head|body|meta|title)\b/i.test(fragment), false)
  assert.ok(fragment.includes('<main class="box"><p>图元内容</p></main>'))
  // head 里的样式保留，并把 html/body 选择器与 vh 单位改写到图元盒子。
  assert.ok(fragment.includes('.scada-html-symbol'))
  assert.ok(fragment.includes('height: 100%'))

  const cleaned = sanitizeHtmlSymbol(document)
  assert.equal(cleaned.includes('页面标题'), false)
  assert.ok(cleaned.includes('图元内容'))
})

test('快照是合法 XML：补 svg 命名空间、空元素自闭合且不重复转义实体', () => {
  const cleaned = sanitizeHtmlSymbol(
    '<div><svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/></svg>' +
      '<p>a &amp; b & c</p><br><img src="data:image/png;base64,iVBORw0KGgo="></div>'
  )
  const document = htmlSymbolSvgDocument({ html: cleaned, width: 128, height: 128 })
  assert.ok(document.includes('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'))
  assert.ok(document.includes('<br />'))
  assert.ok(document.includes('<img src="data:image/png;base64,iVBORw0KGgo=" />'))
  assert.ok(document.includes('a &amp; b &amp; c'))
  assert.equal(document.includes('&amp;amp;'), false)
})

test('Vue 风格指令编译成 HTML 字符串：v-if / v-for / :attr / v-show', async () => {
  const { renderHtmlSymbol } = await import('../frontend/template/html-symbol.mjs')
  const html = renderHtmlSymbol(
    `<div :class="state"><b v-if="n > 1">多</b><b v-else>少</b>` +
      `<i v-for="row in rows">{{ row }}</i><u v-show="0">隐</u></div>`,
    { state: 'run', n: 2, rows: ['a', 'b'] }
  )
  assert.equal(html, '<div class="run"><b>多</b><i>a</i><i>b</i><u style="display:none">隐</u></div>')
})

test('指令模板转义读数，列表项变量不进参数表', async () => {
  const { htmlSymbolVariables, renderHtmlSymbol } = await import('../frontend/template/html-symbol.mjs')
  assert.equal(renderHtmlSymbol('<i v-for="r in rows">{{ r }}</i>', { rows: ['<x>'] }), '<i>&lt;x&gt;</i>')
  assert.deepEqual(
    htmlSymbolVariables('<i v-for="r in rows">{{ r }}</i>{{ extra }}').map((item) => item.name),
    ['rows', 'extra']
  )
})

test('事件绑定与组件指令在模板里被明确拒绝，而不是静默忽略', async () => {
  const { renderHtmlSymbol } = await import('../frontend/template/html-symbol.mjs')
  assert.throws(() => renderHtmlSymbol('<b @click="x">a</b>', { x: 1 }), /不支持事件绑定/)
  // v-model 之类是组件语义；静默丢掉会让人以为写了就生效。
  assert.throws(() => renderHtmlSymbol('<input v-model="x">', { x: 1 }), /不支持 v-model/)
})

test('模板指令可与内联 SVG 混用，并保留大小写敏感属性', async () => {
  const { renderHtmlSymbol } = await import('../frontend/template/html-symbol.mjs')
  const html = renderHtmlSymbol(
    '<svg viewBox="0 0 10 10"><rect v-for="i in 2" :key="i" :width="i * 2" height="2" /></svg>',
    {}
  )
  assert.equal(html, '<svg viewBox="0 0 10 10"><rect width="2" height="2"></rect><rect width="4" height="2"></rect></svg>')
})

test('表单控件按属性定格成静态外观，不再被丢弃', () => {
  const cleaned = sanitizeHtmlSymbol(
    '<div><button>确定</button><input type="text" value="42"><input type="checkbox" checked>' +
      '<select><option>A</option><option selected>B</option></select>' +
      '<progress value="0.5" max="1"></progress><meter value="0.3"></meter>' +
      '<textarea rows="2">备注</textarea><details open><summary>参数</summary>内容</details>' +
      '<canvas width="8" height="8"></canvas></div>'
  )
  for (const tag of ['button', 'input', 'select', 'option', 'progress', 'meter', 'textarea', 'details', 'summary', 'canvas']) {
    assert.ok(cleaned.includes(`<${tag}`), `应保留 <${tag}>`)
  }
  // 布尔属性必须补值，否则整份 XHTML 快照解析失败（图片变坏图）。
  assert.ok(cleaned.includes('checked="checked"'))
  assert.ok(cleaned.includes('selected="selected"'))
  assert.ok(cleaned.includes('open="open"'))
})

test('空元素与自闭合标签在清洗后仍闭合，快照是合法 XML', () => {
  const cleaned = sanitizeHtmlSymbol(
    '<div><input type="text" value="1"><br><img src="data:image/png;base64,iVBORw0KGgo=">' +
      '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/><path d="M0 0L5 5"/></svg></div>'
  )
  assert.ok(cleaned.includes('<input type="text" value="1" />'))
  assert.ok(cleaned.includes('<br />'))
  assert.ok(cleaned.includes('<rect width="10" height="10" fill="#fff" />'))
  assert.ok(cleaned.includes('<path d="M0 0L5 5" />'))
  // 不允许出现「开了没关」的空元素：那正是坏图根因。
  assert.equal(/<input(?![^>]*\/>)/.test(cleaned), false)
})

test('可执行元素与内联文档仍被拒绝，事件属性被丢弃', () => {
  const cleaned = sanitizeHtmlSymbol(
    '<div><script>alert(1)</script><iframe src="https://a"></iframe><video></video>' +
      '<button onclick="x()">点</button><object data="x"></object></div>'
  )
  for (const tag of ['script', 'iframe', 'video', 'object', 'onclick']) {
    assert.equal(cleaned.includes(tag), false, `不应包含 ${tag}`)
  }
  assert.ok(cleaned.includes('<button>点</button>'))
})

test('静态排版诊断只报告必然为空或无交互的写法', () => {
  const canvasWarn = htmlSymbolWarnings('<canvas width="10" height="10"></canvas>')
  assert.ok(canvasWarn.some((text) => text.includes('<canvas>')))
  const controlWarn = htmlSymbolWarnings('<input value="1"><button>确定</button>')
  assert.ok(controlWarn.some((text) => text.includes('点击与输入不会发生')))
  assert.deepEqual(htmlSymbolWarnings('<div><b>纯文本</b><svg><rect /></svg></div>'), [])
})

test('指令模板里的表单控件同样保留，并带上求值后的属性', () => {
  const html = renderHtmlSymbol(
    '<div v-if="n > 1"><input type="text" :value="label" /><button>确定</button></div>',
    { n: 2, label: '泵1' }
  )
  const cleaned = sanitizeHtmlSymbol(html)
  assert.ok(cleaned.includes('<input type="text" value="泵1" />'))
  assert.ok(cleaned.includes('<button>确定</button>'))
})

test('实时文档原样保留脚本，快照路径仍然删掉脚本', () => {
  const source =
    '<div id="t">{{ value }}</div><canvas id="c" width="8" height="8"></canvas>' +
    '<script>document.getElementById("t").dataset.v = 1</script>'
  const live = htmlLiveDocument({ html: source, width: 64, height: 64 })
  // 脚本必须进文档，否则「支持 <script>」是空话。
  assert.ok(live.document.includes('dataset.v = 1'))
  assert.equal(live.scripts, 1)
  // 实时文档没有安全边界：CSP 全放开，作者代码照跑。
  assert.ok(live.document.includes(HTML_LIVE_CSP))
  assert.ok(live.document.includes('default-src * data: blob: '))
  assert.ok(live.document.includes('connect-src * data: blob:'))
  // 桥接脚本要在作者脚本之前，作者才能直接用 scada.onMessage。
  assert.ok(live.document.indexOf('scada.onMessage') < live.document.indexOf('dataset.v = 1'))
  // 静态路径不受影响：快照永远是一张没有脚本的图片。
  assert.equal(sanitizeHtmlSymbol(source).includes('script'), false)
})

test('实时文档：外链脚本与内联事件处理器都原样保留', () => {
  const out = htmlLiveDocument({
    html: '<div>a</div><script src="https://cdn.example/x.js"></script>',
    width: 32,
    height: 32
  })
  // 计数只为「要不要注入宿主运行时」服务，不再代表「被拦下」。
  assert.equal(out.scripts, 0)
  assert.equal(out.externalScripts, 1)
  assert.ok(out.externalScript)
  assert.ok(out.document.includes('src="https://cdn.example/x.js"'))
  const inline = htmlLiveDocument({
    html: '<button onclick="alert(1)">x</button>',
    width: 32,
    height: 32
  })
  assert.ok(inline.document.includes('onclick="alert(1)"'))
})

test('实时文档：远程图片、iframe 与外链样式都原样保留', () => {
  const out = htmlLiveDocument({
    html: '<img src="/admin-api/infra/file/avatar.png"><iframe src="https://example.com/a"></iframe>',
    width: 64,
    height: 64
  })
  assert.ok(out.document.includes('src="/admin-api/infra/file/avatar.png"'))
  assert.ok(out.document.includes('<iframe src="https://example.com/a"></iframe>'))
  // 外链样式与远程资源也放行：作者写 @import 就是真的要它加载。
  const styled = htmlLiveDocument({
    html: '<style>@import url(https://x/a.css);</style><div style="background:url(https://x/a.png)">a</div>',
    width: 8,
    height: 8
  })
  assert.ok(styled.document.includes('@import url(https://x/a.css)'))
  assert.ok(styled.document.includes('background:url(https://x/a.png)'))
  // 未声明来源时 CSP 仍然是全放开，不因缺省而收紧。
  const plain = htmlLiveDocument({ html: '<div>x</div>', width: 8, height: 8 })
  assert.ok(plain.document.includes('img-src * data: blob:'))
})

test('宿主运行时脚本进入 head，作者自己的外链脚本同样保留', () => {
  const runtime = 'http://127.0.0.1:4173/assets/echarts.min.js'
  const out = htmlLiveDocument({
    html: '<div id="chart"></div><script src="https://untrusted.example/x.js"></script>',
    width: 128,
    height: 128,
    runtimeScripts: [runtime]
  })
  // 宿主运行时在 head（早于正文里的作者脚本），作者的脚本原样留在正文。
  //
  // 必须带 `type="module"`：dev 下这个 URL 是带 `import` 的 ESM，classic 标签会直接
  // 语法报错，图元里的 `echarts` 永远是「未注入」——而生产产物恰好自包含，
  // 于是这条只在 dev 上红，最容易被人当成缓存问题。
  assert.ok(out.document.includes(`<script type="module" src="${runtime}"></script>`))
  assert.ok(out.document.includes('src="https://untrusted.example/x.js"'))
  assert.ok(out.document.indexOf(runtime) < out.document.indexOf('untrusted.example'))
  assert.equal(out.externalScripts, 1)
  assert.equal(out.externalScript, true)
})

test('classic 运行时（Vue 全局构建）留在 head、作者 classic 脚本不升级为 module', () => {
  const runtime = 'http://127.0.0.1:4173/assets/vue.runtime.global.prod.js'
  const html = '<div id="symbol-vue-root" data-symbol-runtime="vue"></div><script>Vue.createApp({}).mount("#symbol-vue-root")</script>'
  const out = htmlLiveDocument({ html, width: 64, height: 64, runtimeScripts: [{ url: runtime, module: false }] })
  assert.ok(out.document.includes(`<script src="${runtime}"></script>`))
  assert.equal(out.document.includes(`type="module" src="${runtime}"`), false)
  // classic 运行时在解析阶段就执行完，作者 classic 脚本不需要也没被改写。
  assert.ok(out.document.includes('<script>Vue.createApp({}).mount("#symbol-vue-root")</script>'))
  assert.ok(out.document.indexOf(runtime) < out.document.indexOf('Vue.createApp'))
})

test('module 运行时存在时，正文里的 importmap 提到 head 且早于任何 module 脚本', () => {
  const runtime = 'http://127.0.0.1:4173/assets/worker.js'
  const html =
    '<div id="symbol-vue-root" data-symbol-runtime="vue echarts"></div>' +
    '<script type="importmap">{"imports":{"vue":"data:text/javascript,"}}</script>' +
    '<script type="module">import "vue"</script>'
  const out = htmlLiveDocument({
    html,
    width: 64,
    height: 64,
    runtimeScripts: [{ url: 'http://127.0.0.1:4173/assets/vue.js', module: false }, { url: runtime, module: true }]
  })
  const importmapAt = out.document.indexOf('<script type="importmap">')
  const runtimeAt = out.document.indexOf(`<script type="module" src="${runtime}"></script>`)
  const authorAt = out.document.indexOf('<script type="module">import "vue"</script>')
  assert.ok(importmapAt !== -1 && runtimeAt !== -1 && authorAt !== -1)
  assert.ok(importmapAt < runtimeAt && runtimeAt < authorAt)
  // head 里的 classic Vue 运行时在 importmap 前后都早于正文执行。
  assert.ok(out.document.indexOf('<script src="http://127.0.0.1:4173/assets/vue.js"></script>') < authorAt)
})

test('推送 payload.palette 时活体文档直接更新 --sym-* 变量，不重载 iframe', () => {
  const harness = createLiveBridgeHarness()
  harness.receive({ payload: { state: 'alarm', palette: { body: '#101010', accent: '#ff0000', accentDim: '#ff000040' } } })
  assert.equal(harness.styles.get('--sym-body'), '#101010')
  assert.equal(harness.styles.get('--sym-accent'), '#ff0000')
  assert.equal(harness.styles.get('--sym-accent-dim'), '#ff000040')
  // 环境里没有的键由后续 palette 移除，避免旧状态的颜色残留。
  harness.receive({ payload: { state: 'idle', palette: { body: '#202020' } } })
  assert.equal(harness.styles.get('--sym-body'), '#202020')
  assert.equal(harness.styles.has('--sym-accent'), false)
})

test('注入 module 运行时后，自带 Vue 的源码包脚本同升为 module 以保证执行顺序', () => {
  const runtime = 'http://127.0.0.1:4173/assets/echarts.min.js'
  // 源码包产物的形状：Vue 运行时与挂载代码内联在同一段脚本里。
  const packScript = '<script>var Vue=function(e){return e}({});(function(){var app=Vue.createApp({})})();</script>'
  const html = '<div id="symbol-vue-root" data-symbol-runtime="echarts"></div>' + packScript
  const withRuntime = htmlLiveDocument({ html, width: 64, height: 64, runtimeScripts: [runtime] })
  // classic 脚本立刻执行、module 延迟到解析完再按文档顺序跑。运行时是 module，
  // 作者脚本若是 classic 就会抢跑（生产实测报「宿主运行时不可用：echarts」）。
  assert.ok(withRuntime.document.includes('<script type="module">var Vue=function(e){'))
  // 没有运行时脚本时保持原样：普通 HTML 图元的语义不因这条改动而变。
  const plain = htmlLiveDocument({ html, width: 64, height: 64 })
  assert.ok(plain.document.includes('<script>var Vue=function(e){'))
  assert.equal(plain.document.includes('type="module">var Vue'), false)
})

test('不升级 Vue 编译器产物：`var Vue` 离了 classic 顶层就落不到全局', () => {
  // Vue 编译器把 `var Vue = …` 与挂载代码分在两段 classic 脚本里，后者靠前者的顶层
  // 声明落到 `globalThis`。把它改成 module，`var Vue` 只活在模块作用域，
  // 挂载脚本会立刻报「Vue 运行时未注入」——所以这种脚本必须保持 classic。
  const runtime = 'http://127.0.0.1:4173/assets/echarts.min.js'
  // 真实形状（见 vue-symbol-compiler.mjs 的 `document`）：`var Vue = …` 是 classic，
  // 挂载代码是 `type="module"`。文档里已经有 module，说明顺序已经正确。
  const vue =
    '<div id="symbol-vue-root"></div>' +
    '<script>var Vue=function(e){return e}({})</script>' +
    '<script type="module">Vue.createApp({})</script>'
  const out = htmlLiveDocument({ html: vue, width: 64, height: 64, runtimeScripts: [runtime] })
  assert.ok(
    out.document.includes('<script>var Vue=function(e){return e}({})</script>'),
    '已有 module 脚本的文档必须整体不动'
  )
  // 作者自己写的 `application/json` 数据块同样不动。
  const data = htmlLiveDocument({
    html: '<div id="symbol-vue-root"></div><script type="application/json">{"a":1}</script>',
    width: 64,
    height: 64,
    runtimeScripts: [runtime]
  })
  assert.ok(data.document.includes('<script type="application/json">{"a":1}</script>'))
})

test('脚本块不进白名单清洗，所以 `<` 比较与模板字符串不被误伤', () => {
  // 这正是不复用 sanitizeHtmlSymbol 处理脚本的原因：正则清洗会把这些合法 JS 删坏。
  const code = 'var ok = 1 < 2; var s = `</div>`;'
  const out = htmlLiveDocument({ html: `<div>x</div><script>${code}</script>`, width: 8, height: 8 })
  assert.ok(out.document.includes('1 < 2'))
  assert.ok(out.document.includes('`</div>`'))
})

test('有脚本时 canvas 不再被提示为必然空白', () => {
  assert.ok(htmlSymbolWarnings('<canvas width="8" height="8"></canvas>').length > 0)
  assert.deepEqual(
    htmlSymbolWarnings('<canvas width="8" height="8"></canvas><script>draw()</script>'),
    []
  )
})

test('sanitizeHtmlSymbolLive 原样返回作者源码，一个字节都不删', () => {
  const source =
    '<div onclick="steal()">读数</div><img src="https://x/a.png" onerror="y()">' +
    '<script>var ok = 1 < 2</script><script src="https://x/a.js"></script>'
  const out = sanitizeHtmlSymbolLive(source)
  // 脚本、内联处理器、远程资源全都还在 —— 实时路径不清洗。
  assert.ok(out.html.includes('var ok = 1 < 2'))
  assert.ok(out.html.includes('onclick="steal()"'))
  assert.ok(out.html.includes('src="https://x/a.png"'))
  assert.ok(out.html.includes('src="https://x/a.js"'))
  // 计数只服务「要不要注入宿主运行时」。
  assert.equal(out.scripts, 1)
  assert.equal(out.externalScripts, 1)
})

test('sanitizeHtmlSymbol 仍然清掉脚本（静态快照路径的语义不变）', () => {
  const out = sanitizeHtmlSymbol('<div>a</div><script>alert(1)</script>')
  assert.equal(/<script/i.test(out), false)
  assert.ok(out.includes('<div>a</div>'))
})

test('SVG 的定义、渐变、复用、裁剪与滤镜保留规范大小写', () => {
  const source = '<svg viewBox="0 0 20 20"><defs><linearGradient id="g"><stop offset="1" stop-color="red"/></linearGradient>' +
    '<clipPath id="c"><rect width="10" height="10"/></clipPath>' +
    '<filter id="f"><feGaussianBlur stdDeviation="2"/></filter></defs>' +
    '<use href="#c" fill="url(#g)" filter="url(#f)"/>' +
    '<image href="https://example.com/a.svg"/></svg>'
  const cleaned = sanitizeHtmlSymbol(source)
  for (const tag of ['defs', 'linearGradient', 'stop', 'clipPath', 'filter', 'feGaussianBlur', 'use']) {
    assert.ok(cleaned.includes(`<${tag}`), tag)
  }
  assert.ok(cleaned.includes('</linearGradient>'))
  assert.ok(cleaned.includes('href="#c"'))
  assert.equal(cleaned.includes('https://'), false)
})


test('长取值脚本与超过 32 段的内联 JS 不截断', () => {
  const script = 'a = 1 // ' + 'x'.repeat(9000) + '\n' + 'a = a + 1\n'.repeat(250)
  assert.equal(evaluateHtmlSymbolScript(script).a, 251)
  const code = '/*' + 'x'.repeat(300000) + '*/window.last = 42;'
  const result = htmlLiveDocument({ html: '<b>x</b>' + '<script>window.a=1</script>'.repeat(40) + `<script>${code}</script>` })
  assert.equal(result.truncated, false)
  assert.equal(result.scripts, 41)
  assert.ok(result.document.includes(code))
})

test('脚本中的标签、指令与插值不参与 HTML 解析', () => {
  const script = '<script>const x = "<body>{{ unknown }}</body><div v-if=foo>"; const css="@import";</script>'
  const source = '<div>{{ value }}</div>' + script
  assert.equal(renderHtmlSymbol(source, { value: 42 }), '<div>42</div>' + script)
  assert.ok(sanitizeHtmlSymbolLive(renderHtmlSymbol(source, { value: 42 })).html.includes(script))
  assert.equal(sanitizeHtmlSymbol(source), '<div>{{ value }}</div>')
})

test('HTML 命名实体转成 XML 数字引用，快照不会因 &nbsp; 变成坏图', () => {
  const document = htmlSymbolSvgDocument({
    html: sanitizeHtmlSymbol('<p>a&nbsp;b&mdash;c&hellip;&nbsp;&nbsp;&nbsp;</p>'),
    width: 8,
    height: 8
  })
  // XML 只认 amp/lt/gt/quot/apos；`&nbsp;` 会让整份 <img> 解析失败（naturalWidth=0）。
  // 转换发生在快照 XML 化这一步（live 文档走 HTML 解析，`&nbsp;` 本身合法）。
  assert.equal(/&(?:nbsp|mdash|hellip);/.test(document), false)
  assert.ok(document.includes('&#160;'))
  assert.ok(document.includes('&#8212;'))
  // 五个合法实体与数字引用必须原样保留，不能重复转义。
  assert.ok(sanitizeHtmlSymbol('<p>a &amp; b</p>').includes('&amp;'))
  // 未知实体也要产出合法 XML：宁可显示 &name; 的原文，也不能让整张图变坏图。
  const unknown = htmlSymbolSvgDocument({ html: '<p>&bogus;</p>', width: 8, height: 8 })
  assert.equal(unknown.includes('&bogus;'), false)
  assert.ok(unknown.includes('&amp;bogus;'))
})

test('整页源码按设计视口排版，宽度型 @media 在清洗阶段静态求值', () => {
  const source = `<!doctype html><html><head><style>
    main{width:min(1216px,calc(100% - 128px))}
    @media(max-width:660px){main{width:calc(100% - 26px)}.stage{display:none}}
    @media (min-width: 661px) and (max-width: 1300px){main{width:1000px}}
    @media (min-width:1301px){main{width:1216px}}
    @media (prefers-reduced-motion: reduce){*{animation:none}}
  </style></head><body><main>整页内容</main></body></html>`
  const fragment = htmlSymbolFragment(source, { width: 128, height: 128 })
  // 包装成固定设计视口：视口信息必须留在片段里，快照与实时文档都靠它算 contain。
  assert.ok(fragment.includes('class="scada-html-page" data-scada-page="1440x900"'))
  // 1440 宽命中 min-width:1301 分支，另外两条（660 / 661–1300）必须被丢弃——
  // 否则放进 128 盒子后浏览器会按盒子宽度重新求值，正好命中移动端分支。
  assert.ok(fragment.includes('width:1216px'))
  assert.equal(fragment.includes('calc(100% - 26px)'), false)
  assert.equal(fragment.includes('width:1000px'), false)
  // 与视口无关的条件原样保留（行为交给浏览器）。
  assert.ok(fragment.includes('prefers-reduced-motion'))
  // 页面级选择器改写到页面容器上，普通元素（main / header）保持原样。
  assert.ok(fragment.includes('main{width:min(1216px'))
  assert.equal(fragment.includes('.scada-html-symbol{width:min'), false)
})

test('整页模式把 vh/vw 换算成设计视口像素，片段模式仍是百分比', () => {
  const page = htmlSymbolFragment(
    '<html><head><style>body{min-height:100vh}header{height:8vh}' +
      '@media(max-width:660px){header{height:40px}}</style></head><body><p>x</p></body></html>',
    { width: 128, height: 128 }
  )
  assert.ok(page.includes('min-height:900px'))
  assert.ok(page.includes('height:72px'))
  // 没有宽度型 @media 的伪文档不走整页模式，vh 仍按盒子的百分比走。
  const plain = htmlSymbolFragment('<style>.a{height:50vh}</style><div class="a">x</div>', {
    width: 128,
    height: 128
  })
  assert.equal(/scada-html-page/.test(plain), false)
  assert.ok(plain.includes('height:50%'))
})

test('contain 适配数学：等比缩放到盒子内并居中', () => {
  const wide = htmlSymbolPageFit({ boxW: 128, boxH: 128, pageW: 1440, pageH: 900 })
  assert.equal(wide.scale, 128 / 1440)
  assert.equal(wide.x, 0)
  assert.equal(Math.round(wide.y - 24), 0)
  const tall = htmlSymbolPageFit({ boxW: 128, boxH: 128, pageW: 900, pageH: 1440 })
  assert.equal(tall.scale, 128 / 1440)
  assert.equal(tall.y, 0)
  assert.ok(Math.abs(tall.x - 24) < 1e-9)
  // 快照与实时文档共用这一份数学，样式必须真的按它输出。
  const style = htmlSymbolPageStyle('<div data-scada-page="1440x900">x</div>', 128, 128)
  assert.ok(style.includes('top:24px'))
  assert.ok(style.includes(`scale(${Math.round((128 / 1440) * 1000) / 1000})`))
  // 片段路径不产出任何页面适配样式。
  assert.equal(htmlSymbolPageStyle('<div>x</div>', 128, 128), '')
})

test('整页包装是幂等的：实时文档二次清洗不会把设计视口拆掉', () => {
  const source = `<!doctype html><html><head><style>@media(max-width:660px){main{display:none}}</style></head>
    <body><main>海报</main></body></html>`
  const once = sanitizeHtmlSymbolLive(source).html
  assert.ok(once.includes('data-scada-page="1440x900"'))
  // 运行态把片段再喂回 htmlSymbolFragment 时不重新收敛，否则会退回按盒子排版。
  const twice = htmlSymbolFragment(once, { width: 128, height: 128 })
  assert.equal(twice, once)
  const live = htmlLiveDocument({ html: once, width: 128, height: 128 })
  assert.ok(live.document.includes('data-scada-page="1440x900"'))
  // 实时文档的页面容器**不缩放**：iframe 本身就按设计视口开（见下一条用例），
  // 缩放交给外层元素。页面容器上也带 scale 的话，几何会被缩两次。
  // 基础样式里那条同名规则在前，页面几何在后并带 !important，先命中后者。
  assert.ok(live.document.includes('left:0!important;top:0!important;width:1440px!important'))
  assert.equal(/scada-html-page\{[^}]*transform:scale/.test(live.document), false)
})

test('整页源码的实时 iframe 按设计视口开框：脚本里的 matchMedia 才能读到 1440', () => {
  const html = sanitizeHtmlSymbolLive(
    '<!doctype html><html><head><style>@media(max-width:660px){main{width:10px}}</style></head>' +
      '<body><main>x</main></body></html>'
  ).html
  const frame = htmlSymbolLiveViewport(html, 128, 128)
  assert.deepEqual(frame, { width: 1440, height: 900, scale: 128 / 1440, x: 0, y: 24 })
  // 盒子比设计视口宽时（例如 2000×1200），仍然是等比放大而不是拉伸。
  const bigger = htmlSymbolLiveViewport(html, 2000, 1200)
  assert.equal(bigger.scale, Math.min(2000 / 1440, 1200 / 900))
  // 片段不是整页，iframe 直接按图元盒子开。
  assert.equal(htmlSymbolLiveViewport('<div>x</div>', 128, 128), null)
  // 页面容器在实时文档里不缩放、居中的位移交给外层。
  const style = htmlSymbolPageBaseStyle(html)
  assert.ok(style.includes('width:1440px!important'))
  assert.ok(style.includes('height:900px!important'))
  assert.equal(style.includes('transform:scale'), false)
  assert.equal(htmlSymbolPageBaseStyle('<div>x</div>'), '')
})

test('scada.permitted 只把权限码发给宿主，结论与错误都由宿主回推', async () => {
  const harness = createLiveBridgeHarness()
  await assert.rejects(harness.run('window.scada.permitted([])'), /1 至 32/)
  await assert.rejects(harness.run(`window.scada.permitted('asset:update')`), /1 至 32/)
  await assert.rejects(harness.run(`window.scada.permitted(['bad code'])`), /权限码必须/)
  assert.equal(harness.messages.length, 0)

  const granted = harness.run(`window.scada.permitted(['asset:update','asset:delete','asset:update'])`)
  await flushBridgeMicrotasks()
  const request = harness.messages.at(-1)
  assert.equal(request.channel, HTML_LIVE_REPLY)
  assert.equal(request.kind, 'permission-request')
  assert.deepEqual(request.codes, ['asset:update', 'asset:delete'])
  harness.receive({ kind: 'permission-result', requestId: request.requestId, allowed: true })
  assert.equal(await granted, true)

  const denied = harness.run(`window.scada.permitted(['asset:delete'])`)
  await flushBridgeMicrotasks()
  harness.receive({ kind: 'permission-result', requestId: harness.messages.at(-1).requestId, allowed: false })
  assert.equal(await denied, false)

  const failed = harness.run(`window.scada.permitted(['asset:delete'])`)
  await flushBridgeMicrotasks()
  harness.receive({ kind: 'permission-result', requestId: harness.messages.at(-1).requestId, allowed: false, error: '宿主权限判定失败' })
  await assert.rejects(failed, /宿主权限判定失败/)

  const pending = []
  for (let index = 0; index < 8; index += 1) pending.push(harness.run(`window.scada.permitted(['asset:${index}'])`))
  await assert.rejects(harness.run(`window.scada.permitted(['asset:overflow'])`), /并发权限请求过多/)
  for (const task of pending) task.catch(() => {})
})
