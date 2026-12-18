'use strict'

const { randomBytes } = require('node:crypto')

const MAX_TEXT = 5000
const MAX_CAPTURE_CHARS = 8 * 1024 * 1024
const ACTION_NAMES = new Set(['navigate', 'click', 'type', 'press', 'scroll', 'back', 'forward', 'reload', 'wait'])
const EFFECTS = new Set(['none', 'pay', 'delete', 'run', 'send', 'move', 'agree'])
const REF_PATTERN = /^r\d{1,3}$/

const KEY_DEFINITIONS = Object.freeze({
  Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', vk: 9 },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  Delete: { key: 'Delete', code: 'Delete', vk: 46 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  Home: { key: 'Home', code: 'Home', vk: 36 },
  End: { key: 'End', code: 'End', vk: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', vk: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', vk: 34 },
  Space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
})

const INFO_SCRIPT = `(() => ({
  url: String(location.href),
  title: String(document.title || ''),
  viewport: { width: window.innerWidth, height: window.innerHeight },
  scroll: { x: window.scrollX, y: window.scrollY }
}))()`

const OBSERVE_SCRIPT = `(() => {
  const selector = 'a[href],button,input:not([type="hidden"]),textarea,select,[role="button"],[role="link"],[contenteditable="true"]'
  const old = document.querySelectorAll('[data-opensky-ref]')
  for (const element of old) element.removeAttribute('data-opensky-ref')
  const viewport = { width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) }
  const clean = (value) => String(value || '').replace(/\\s+/g, ' ').trim().slice(0, 120)
  const roleOf = (element) => {
    const tag = element.tagName.toLowerCase()
    if (element.getAttribute('role')) return element.getAttribute('role')
    if (tag === 'a') return 'link'
    if (tag === 'button') return 'button'
    if (tag === 'textarea') return 'textbox'
    if (tag === 'select') return 'combobox'
    if (tag === 'input') return element.type || 'input'
    return tag
  }
  const visible = (element, rect) => {
    if (rect.width < 1 || rect.height < 1) return false
    if (rect.bottom <= 0 || rect.top >= viewport.height || rect.right <= 0 || rect.left >= viewport.width) return false
    if (typeof element.checkVisibility === 'function') {
      return element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    }
    const style = getComputedStyle(element)
    return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) !== 0
  }
  const elements = []
  let index = 0
  for (const element of document.querySelectorAll(selector)) {
    if (elements.length >= 80) break
    const rect = element.getBoundingClientRect()
    if (!visible(element, rect)) continue
    const ref = 'r' + index++
    element.setAttribute('data-opensky-ref', ref)
    const label = element.getAttribute('aria-label')
      || element.getAttribute('title')
      || element.getAttribute('placeholder')
      || element.getAttribute('alt')
      || (element.tagName === 'INPUT' ? '' : element.innerText)
      || element.getAttribute('name')
      || ''
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    elements.push({
      ref,
      tag: element.tagName.toLowerCase(),
      role: roleOf(element),
      label: clean(label),
      x: Math.max(0, Math.min(1000, Math.round(centerX * 1000 / viewport.width))),
      y: Math.max(0, Math.min(1000, Math.round(centerY * 1000 / viewport.height))),
      disabled: Boolean(element.disabled),
    })
  }
  return {
    url: String(location.href),
    title: String(document.title || ''),
    viewport,
    scroll: { x: window.scrollX, y: window.scrollY },
    elements,
  }
})()`

function abortError() {
  return new DOMException('Request cancelled', 'AbortError')
}

function isAbortError(error) {
  return error?.name === 'AbortError' || error instanceof DOMException && error.name === 'AbortError'
}

function isHttpUrl(value) {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
  } catch {
    return false
  }
}

function normalizeAction(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('浏览器动作格式无效')
  const action = raw.action
  if (typeof action !== 'string' || !ACTION_NAMES.has(action)) throw new Error('不支持的浏览器动作')
  const effect = raw.effect === undefined ? 'none' : raw.effect
  if (typeof effect !== 'string' || !EFFECTS.has(effect)) throw new Error('浏览器动作 effect 无效')
  if (action === 'navigate') {
    const url = typeof raw.url === 'string' ? raw.url.trim() : ''
    if (!isHttpUrl(url)) throw new Error('浏览器只允许打开 http/https 网址')
    return { action, url, effect }
  }
  if (action === 'click') {
    if (typeof raw.ref !== 'string' || !REF_PATTERN.test(raw.ref)) throw new Error('浏览器元素 ref 无效')
    return { action, ref: raw.ref, effect }
  }
  if (action === 'type') {
    if (typeof raw.ref !== 'string' || !REF_PATTERN.test(raw.ref)) throw new Error('浏览器元素 ref 无效')
    if (typeof raw.text !== 'string' || raw.text.length > MAX_TEXT) throw new Error('浏览器输入文本无效')
    if (raw.clear !== undefined && typeof raw.clear !== 'boolean') throw new Error('浏览器 clear 参数无效')
    return { action, ref: raw.ref, text: raw.text, clear: raw.clear === true, effect }
  }
  if (action === 'press') {
    if (typeof raw.key !== 'string' || !Object.hasOwn(KEY_DEFINITIONS, raw.key)) throw new Error('浏览器按键无效')
    return { action, key: raw.key, effect }
  }
  if (action === 'scroll') {
    if (!Number.isInteger(raw.dy) || Math.abs(raw.dy) > 3000) throw new Error('浏览器滚动量无效')
    return { action, dy: raw.dy, effect }
  }
  if (action === 'wait') {
    const ms = raw.ms === undefined ? 500 : raw.ms
    if (!Number.isInteger(ms) || ms < 50 || ms > 5000) throw new Error('浏览器等待时间无效')
    return { action, ms, effect }
  }
  return { action, effect }
}

function textOfError(error) {
  return error instanceof Error ? error.message : String(error)
}

function raceSignal(promise, signal) {
  if (signal === undefined) return Promise.resolve(promise)
  if (signal.aborted) return Promise.reject(abortError())
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

function delayWithSignal(delay, ms, signal) {
  return raceSignal(delay(ms), signal)
}

function refSelector(ref) {
  return `[data-opensky-ref="${ref}"]`
}

function scrollRefScript(ref) {
  return `(() => {
    const element = document.querySelector(${JSON.stringify(refSelector(ref))})
    if (!element) return { error: '页面元素已失效，请重新观察' }
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' })
    return { ok: true }
  })()`
}

function locateRefScript(ref) {
  return `(() => {
    const element = document.querySelector(${JSON.stringify(refSelector(ref))})
    if (!element) return { error: '页面元素已失效，请重新观察' }
    if (element.disabled) return { error: '目标元素已禁用' }
    const rect = element.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return { error: '目标元素当前不可见' }
    const width = Math.max(1, window.innerWidth)
    const height = Math.max(1, window.innerHeight)
    const x = Math.max(0, Math.min(width - 1, rect.left + rect.width / 2))
    const y = Math.max(0, Math.min(height - 1, rect.top + rect.height / 2))
    const hit = document.elementFromPoint(x, y)
    if (!hit || (hit !== element && !element.contains(hit))) {
      return { error: '目标元素被其他内容遮挡，请重新观察' }
    }
    return {
      ok: true,
      x,
      y,
      nx: Math.max(0, Math.min(1000, Math.round(x * 1000 / width))),
      ny: Math.max(0, Math.min(1000, Math.round(y * 1000 / height))),
    }
  })()`
}

function typeTargetScript(ref) {
  return `(() => {
    const element = document.querySelector(${JSON.stringify(refSelector(ref))})
    if (!element) return { error: '页面元素已失效，请重新观察' }
    if (element.disabled) return { error: '目标元素已禁用' }
    if (element.readOnly) return { error: '目标元素不支持输入文本' }
    const tag = element.tagName.toLowerCase()
    if (tag === 'textarea') return { ok: true }
    if (tag === 'input') {
      const textTypes = ['text', 'search', 'email', 'url', 'tel', 'password', 'number']
      if (!textTypes.includes(String(element.type || 'text').toLowerCase())) {
        return { error: '目标元素不支持输入文本' }
      }
      return { ok: true }
    }
    if (element.isContentEditable) return { ok: true }
    return { error: '目标元素不支持输入文本' }
  })()`
}

function clearRefScript(ref) {
  return `(() => {
    const element = document.querySelector(${JSON.stringify(refSelector(ref))})
    if (!element) return { error: '页面元素已失效，请重新观察' }
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')?.set
      if (setter) setter.call(element, '')
      else element.value = ''
      element.dispatchEvent(new Event('input', { bubbles: true }))
      return { ok: true }
    }
    if (element.isContentEditable) {
      element.textContent = ''
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }))
      return { ok: true }
    }
    return { error: '目标元素不支持输入文本' }
  })()`
}

function createBrowserController(options) {
  const {
    createWindow,
    emit,
    delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    timeoutMs = 30000,
  } = options
  if (typeof createWindow !== 'function') throw new Error('浏览器窗口工厂不可用')
  let current
  let queue = Promise.resolve()

  function safeEmit(event) {
    try {
      emit(event)
    } catch {
      // 页面助手窗口销毁后事件通道可能关闭，下一次 stop 会重置全部状态。
    }
  }

  function state() {
    if (current === undefined) return { active: false, agentEnabled: false }
    return {
      active: true,
      agentEnabled: current.agentEnabled,
      capabilities: { browser: 'electron', tabs: false, selectedBy: 'dom-ref' },
    }
  }

  function enqueue(task) {
    const next = queue.then(task, task)
    queue = next.then(() => undefined, () => undefined)
    return next
  }

  function checked(sessionId) {
    if (current === undefined || typeof sessionId !== 'string' || current.id !== sessionId) {
      throw new Error('浏览器操控会话已结束或无效')
    }
    return current
  }

  function runExclusive(session, task) {
    const generation = session.generation
    return enqueue(async () => {
      if (current !== session || session.generation !== generation) throw abortError()
      const controller = new AbortController()
      session.active = controller
      try {
        return await task(controller.signal)
      } finally {
        if (session.active === controller) session.active = undefined
      }
    })
  }

  async function command(session, method, params, signal) {
    const result = await raceSignal(session.webContents.debugger.sendCommand(method, params), signal)
    return result
  }

  async function evaluate(session, expression, signal) {
    const result = await command(session, 'Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: false,
    }, signal)
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text || '页面脚本执行失败')
    }
    return result.result?.value
  }

  async function screenshot(session, signal) {
    const result = await command(session, 'Page.captureScreenshot', {
      format: 'jpeg',
      quality: 70,
      fromSurface: true,
      captureBeyondViewport: false,
    }, signal)
    const data = result?.data
    if (typeof data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      throw new Error('浏览器截图无效')
    }
    const image = `data:image/jpeg;base64,${data}`
    if (image.length > MAX_CAPTURE_CHARS) throw new Error('浏览器截图超过大小限制')
    return image
  }

  async function pageInfo(session, signal) {
    const info = await evaluate(session, INFO_SCRIPT, signal)
    const viewport = {
      width: Math.max(1, Number(info?.viewport?.width) || 1),
      height: Math.max(1, Number(info?.viewport?.height) || 1),
    }
    return {
      url: typeof info?.url === 'string' ? info.url : '',
      title: typeof info?.title === 'string' ? info.title : '',
      viewport,
      scroll: info?.scroll ?? { x: 0, y: 0 },
    }
  }

  async function waitSettled(session, signal) {
    await delayWithSignal(delay, 180, signal)
    const deadline = Date.now() + 15000
    while (session.webContents.isLoading?.()) {
      if (Date.now() > deadline) throw new Error('浏览器页面加载超时')
      await delayWithSignal(delay, 100, signal)
    }
  }

  async function navigateTo(session, url, signal) {
    if (!isHttpUrl(url)) throw new Error('浏览器只允许打开 http/https 网址')
    let timer
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('浏览器页面加载超时')), timeoutMs)
    })
    try {
      const loading = Promise.resolve(session.webContents.loadURL(url))
      await raceSignal(Promise.race([loading, timeout]), signal)
    } catch (error) {
      if (signal.aborted) {
        try { session.webContents.stop?.() } catch {}
        throw abortError()
      }
      if (error instanceof Error && error.message === '浏览器页面加载超时') {
        try { session.webContents.stop?.() } catch {}
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
    session.lastPoint = undefined
    await waitSettled(session, signal)
  }

  async function locateRef(session, ref, signal) {
    const preparation = await evaluate(session, scrollRefScript(ref), signal)
    if (preparation?.error) throw new Error(preparation.error)
    await delayWithSignal(delay, 80, signal)
    const located = await evaluate(session, locateRefScript(ref), signal)
    if (located?.error) throw new Error(located.error)
    return located
  }

  async function dispatchClick(session, point, signal) {
    await command(session, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none', buttons: 0 }, signal)
    await command(session, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', buttons: 1, clickCount: 1 }, signal)
    await command(session, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', buttons: 0, clickCount: 1 }, signal)
  }

  async function clickRef(session, ref, signal) {
    const point = await locateRef(session, ref, signal)
    session.lastPoint = { px: point.x, py: point.y }
    safeEmit({ type: 'pointer', x: point.nx, y: point.ny, phase: 'move' })
    await dispatchClick(session, point, signal)
    safeEmit({ type: 'tap', x: point.nx, y: point.ny })
    await waitSettled(session, signal)
    return point
  }

  async function typeRef(session, ref, signal) {
    const target = await evaluate(session, typeTargetScript(ref), signal)
    if (target?.error) throw new Error(target.error)
    await clickRef(session, ref, signal)
  }

  async function performAction(session, action, signal) {
    if (action.action === 'navigate') {
      await navigateTo(session, action.url, signal)
      return { ok: true }
    }
    if (action.action === 'click') {
      await clickRef(session, action.ref, signal)
      return { ok: true }
    }
    if (action.action === 'type') {
      await typeRef(session, action.ref, signal)
      if (action.clear) {
        const cleared = await evaluate(session, clearRefScript(action.ref), signal)
        if (cleared?.error) throw new Error(cleared.error)
      }
      await command(session, 'Input.insertText', { text: action.text }, signal)
      await waitSettled(session, signal)
      return { ok: true }
    }
    if (action.action === 'press') {
      const definition = KEY_DEFINITIONS[action.key]
      const base = {
        key: definition.key,
        code: definition.code,
        windowsVirtualKeyCode: definition.vk,
        nativeVirtualKeyCode: definition.vk,
      }
      const down = { ...base, type: definition.text ? 'keyDown' : 'rawKeyDown', ...(definition.text ? { text: definition.text } : {}) }
      await command(session, 'Input.dispatchKeyEvent', down, signal)
      await command(session, 'Input.dispatchKeyEvent', { ...base, type: 'keyUp' }, signal)
      await waitSettled(session, signal)
      return { ok: true }
    }
    if (action.action === 'scroll') {
      const info = await pageInfo(session, signal)
      const x = session.lastPoint?.px ?? info.viewport.width / 2
      const y = session.lastPoint?.py ?? info.viewport.height / 2
      await command(session, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: action.dy }, signal)
      await waitSettled(session, signal)
      return { ok: true }
    }
    if (action.action === 'back' || action.action === 'forward') {
      const history = session.webContents.navigationHistory
      if (history && typeof history[action.action === 'back' ? 'goBack' : 'goForward'] === 'function') {
        history[action.action === 'back' ? 'goBack' : 'goForward']()
      } else if (typeof session.webContents[action.action === 'back' ? 'goBack' : 'goForward'] === 'function') {
        session.webContents[action.action === 'back' ? 'goBack' : 'goForward']()
      } else {
        throw new Error('当前浏览器不支持历史导航')
      }
      await waitSettled(session, signal)
      return { ok: true }
    }
    if (action.action === 'reload') {
      session.webContents.reload()
      await waitSettled(session, signal)
      return { ok: true }
    }
    if (action.action === 'wait') {
      await delayWithSignal(delay, action.ms, signal)
      return { ok: true }
    }
    throw new Error('不支持的浏览器动作')
  }

  async function start(payload) {
    if (payload?.consent !== true) throw new Error('必须先确认允许浏览器截屏和自动操作')
    if (current !== undefined) throw new Error('已有浏览器操控会话正在运行')
    let win
    try {
      win = createWindow()
      const webContents = win.webContents
      // Electron 新窗口尚未提交页面时，Page.enable 会一直等待；先建立空白文档再连接调试器。
      if (typeof webContents.getURL === 'function' && webContents.getURL() === '') {
        await webContents.loadURL('about:blank')
      }
      if (webContents.debugger.isAttached()) throw new Error('浏览器调试通道已被占用')
      webContents.debugger.attach('1.3')
      await command({ webContents }, 'Page.enable', {}, undefined)
      await command({ webContents }, 'Runtime.enable', {}, undefined)
    } catch (error) {
      try { win?.webContents?.debugger?.detach?.() } catch {}
      try { if (win && !win.isDestroyed()) win.destroy() } catch {}
      throw new Error(`无法开启浏览器操控：${textOfError(error)}`)
    }

    const session = {
      id: randomBytes(24).toString('hex'),
      window: win,
      webContents: win.webContents,
      agentEnabled: false,
      generation: 0,
      active: undefined,
      lastPoint: undefined,
    }
    current = session
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isHttpUrl(url) && current?.window === win) {
        void runExclusive(current, (signal) => navigateTo(session, url, signal)).catch((error) => {
          if (!isAbortError(error)) safeEmit({ type: 'error', message: textOfError(error) })
        })
      }
      return { action: 'deny' }
    })
    win.once('closed', () => {
      if (current !== session) return
      session.generation++
      session.active?.abort()
      current = undefined
      safeEmit({ type: 'state', active: false, agentEnabled: false })
    })
    win.show()
    safeEmit({ type: 'state', ...state() })
    return { sessionId: session.id, ...state() }
  }

  async function stop(sessionId) {
    if (current === undefined) return state()
    if (sessionId !== undefined) checked(sessionId)
    const session = current
    session.generation++
    session.active?.abort()
    current = undefined
    try {
      if (session.webContents.debugger?.isAttached?.()) session.webContents.debugger.detach()
    } catch {}
    try {
      if (!session.window.isDestroyed()) session.window.destroy()
    } catch {}
    safeEmit({ type: 'state', active: false, agentEnabled: false })
    return state()
  }

  async function setAgentEnabled(sessionId, enabled) {
    const session = checked(sessionId)
    if (typeof enabled !== 'boolean') throw new Error('AI 操控开关必须是布尔值')
    if (!enabled) {
      session.generation++
      session.active?.abort()
    }
    session.agentEnabled = enabled
    safeEmit({ type: 'state', ...state() })
    return state()
  }

  async function capture(sessionId) {
    const session = checked(sessionId)
    return runExclusive(session, async (signal) => {
      const info = await pageInfo(session, signal)
      const image = await screenshot(session, signal)
      return { image, viewport: info.viewport, page: { url: info.url, title: info.title } }
    })
  }

  async function observe(sessionId) {
    const session = checked(sessionId)
    return runExclusive(session, async (signal) => {
      const info = await evaluate(session, OBSERVE_SCRIPT, signal)
      const image = await screenshot(session, signal)
      return {
        image,
        viewport: info?.viewport ?? { width: 1, height: 1 },
        page: { url: String(info?.url || ''), title: String(info?.title || '') },
        elements: Array.isArray(info?.elements) ? info.elements : [],
      }
    })
  }

  async function act(payload) {
    const session = checked(payload?.sessionId)
    const actor = payload?.actor
    if (actor !== 'agent' && actor !== 'manual') throw new Error('浏览器动作来源无效')
    if (actor === 'agent' && !session.agentEnabled) throw new Error('尚未允许 AI 操控浏览器')
    const action = normalizeAction(payload?.action)
    const risky = action.effect !== 'none'
    if (actor === 'agent' && risky && payload?.confirmed !== true) {
      throw new Error('该浏览器动作包含高风险操作，必须先让用户确认')
    }
    if (actor === 'manual' && action.action !== 'navigate' && action.action !== 'wait') {
      throw new Error('手动操作只支持打开网址')
    }
    if (session.actionBusy) throw new Error('上一条浏览器动作仍在执行')
    session.actionBusy = true
    try {
      return await runExclusive(session, async (signal) => performAction(session, action, signal))
    } finally {
      session.actionBusy = false
    }
  }

  function cancel(sessionId) {
    const session = checked(sessionId)
    session.generation++
    session.active?.abort()
  }

  return { start, stop, capture, observe, act, cancel, setAgentEnabled, state }
}

function sameOrigin(url, origin) {
  try {
    return new URL(url).origin === new URL(origin).origin
  } catch {
    return false
  }
}

/** 把浏览器操控挂到 Electron 主进程：浏览器在独立隔离窗口运行，使用 CDP 而不是系统鼠标。 */
function installBrowserControl(options) {
  const { ipcMain, BrowserWindow, localOrigin } = options
  let owner
  let controller
  let handlersInstalled = false

  function send(channel, payload) {
    if (!owner || owner.isDestroyed()) return
    owner.webContents.send(`std-browser:${channel}`, payload)
  }
  function ensureController() {
    if (controller !== undefined) return controller
    controller = createBrowserController({
      emit: (event) => send('event', event),
      createWindow: () => {
        const win = new BrowserWindow({
          width: 1180,
          height: 820,
          minWidth: 720,
          minHeight: 520,
          show: false,
          autoHideMenuBar: true,
          title: 'OpenSky Browser',
          backgroundColor: '#ffffff',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            partition: 'opensky-browser',
            backgroundThrottling: false,
          },
        })
        const userAgent = win.webContents.getUserAgent()
        win.webContents.setUserAgent(userAgent.replace(/\sElectron\/[^\s]+/g, ''))
        win.webContents.on('will-navigate', (event, url) => {
          if (!isHttpUrl(url)) event.preventDefault()
        })
        win.webContents.on('will-redirect', (event, url) => {
          if (!isHttpUrl(url)) event.preventDefault()
        })
        return win
      },
    })
    return controller
  }
  function trusted(event) {
    if (!owner || owner.isDestroyed() || event.sender !== owner.webContents || event.senderFrame !== owner.webContents.mainFrame) {
      return false
    }
    return sameOrigin(event.senderFrame.url, localOrigin)
  }
  function assertTrusted(event) {
    if (!trusted(event)) throw new Error('仅允许本地桌面壳使用浏览器操控')
  }
  function installHandlers() {
    if (handlersInstalled) return
    handlersInstalled = true
    ipcMain.handle('std-browser:start', (event, payload) => {
      assertTrusted(event)
      return ensureController().start(payload)
    })
    ipcMain.handle('std-browser:stop', (event, sessionId) => {
      assertTrusted(event)
      return ensureController().stop(sessionId)
    })
    ipcMain.handle('std-browser:capture', (event, sessionId) => {
      assertTrusted(event)
      return ensureController().capture(sessionId)
    })
    ipcMain.handle('std-browser:observe', (event, sessionId) => {
      assertTrusted(event)
      return ensureController().observe(sessionId)
    })
    ipcMain.handle('std-browser:act', (event, payload) => {
      assertTrusted(event)
      return ensureController().act(payload)
    })
    ipcMain.handle('std-browser:cancel', (event, sessionId) => {
      assertTrusted(event)
      return ensureController().cancel(sessionId)
    })
    ipcMain.handle('std-browser:set-agent', (event, payload) => {
      assertTrusted(event)
      return ensureController().setAgentEnabled(payload?.sessionId, payload?.enabled)
    })
  }
  function attachWindow(nextOwner) {
    if (owner && !owner.isDestroyed()) void controller?.stop().catch(() => {})
    owner = nextOwner
    controller = undefined
    const attachedOwner = nextOwner
    attachedOwner.on('closed', () => {
      if (owner !== attachedOwner) return
      const previous = controller
      controller = undefined
      owner = undefined
      void previous?.stop().catch(() => {})
    })
    attachedOwner.webContents.on('did-start-loading', () => {
      if (owner !== attachedOwner) return
      void controller?.stop().catch(() => {})
    })
  }
  installHandlers()
  return {
    attachWindow,
    state: () => controller?.state(),
    stop: () => controller?.stop(),
  }
}

module.exports = { createBrowserController, installBrowserControl, isHttpUrl, normalizeAction, OBSERVE_SCRIPT }
