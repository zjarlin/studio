'use strict'

const { randomBytes } = require('node:crypto')

const MAX_CAPTURE_CHARS = 8 * 1024 * 1024
const EFFECTS = new Set(['none', 'pay', 'delete', 'run', 'send', 'move', 'agree'])

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function pointerOf(point, bounds) {
  const width = Math.max(1, bounds.width)
  const height = Math.max(1, bounds.height)
  return {
    x: Math.max(0, Math.min(1000, Math.round(((point.x - bounds.x) * 1000) / width))),
    y: Math.max(0, Math.min(1000, Math.round(((point.y - bounds.y) * 1000) / height))),
  }
}

function cloneSteps(steps) {
  if (!Array.isArray(steps)) throw new Error('桌面动作必须是数组')
  if (steps.length === 0 || steps.length > 8) throw new Error('桌面动作数量必须在 1 到 8 之间')
  let cloned
  try {
    cloned = JSON.parse(JSON.stringify(steps))
  } catch {
    throw new Error('桌面动作包含无法序列化的内容')
  }
  for (const step of cloned) {
    if (step === null || typeof step !== 'object' || Array.isArray(step)) throw new Error('桌面动作格式无效')
    if (step.effect === undefined) step.effect = 'none'
    if (typeof step.effect !== 'string' || !EFFECTS.has(step.effect)) throw new Error('桌面动作 effect 无效')
  }
  return cloned
}

function wrapDriver(driver, emit, boundsRef, options) {
  const { setInputPassthrough, isWindowFocused, inputPassthroughAvailable } = options
  async function through(fn) {
    if (!inputPassthroughAvailable()) {
      throw new Error('当前窗口无法让鼠标输入穿透，请先移开或最小化助手窗口后再操作')
    }
    setInputPassthrough(true)
    try {
      return await fn()
    } finally {
      setInputPassthrough(false)
    }
  }
  function checkKeyboardTarget() {
    if (isWindowFocused()) {
      throw new Error('助手窗口仍有键盘焦点；请先点击桌面画面中的目标窗口，再执行键盘输入')
    }
  }
  const at = (point) => {
    const bounds = boundsRef.value
    return bounds ? pointerOf(point, bounds) : undefined
  }
  const wrapped = { ...driver }
  for (const method of ['move', 'click', 'scroll', 'press', 'type', 'pin', 'unpin']) {
    if (typeof driver[method] === 'function') wrapped[method] = driver[method].bind(driver)
  }
  if (typeof driver.move === 'function') {
    wrapped.move = async (point) => {
      const normalized = at(point)
      if (normalized) emit({ type: 'pointer', ...normalized, phase: 'move' })
      return through(() => driver.move(point))
    }
  }
  if (typeof driver.click === 'function') {
    wrapped.click = async (point, button, count) => {
      const normalized = at(point)
      if (normalized) emit({ type: 'pointer', ...normalized, phase: 'tap' })
      const result = await through(() => driver.click(point, button, count))
      if (normalized) emit({ type: 'tap', ...normalized })
      return result
    }
  }
  if (typeof driver.scroll === 'function') {
    wrapped.scroll = async (dy) => {
      emit({ type: 'scroll', dy })
      return through(() => driver.scroll(dy))
    }
  }
  if (typeof driver.press === 'function') {
    wrapped.press = async (value, signal) => {
      emit({ type: 'key', key: value })
      checkKeyboardTarget()
      return driver.press(value, signal)
    }
  }
  if (typeof driver.type === 'function') {
    wrapped.type = async (value, signal) => {
      emit({ type: 'typing', length: String(value).length })
      checkKeyboardTarget()
      return driver.type(value, signal)
    }
  }
  return wrapped
}

/** 创建桌面控制内核：整批校验、会话隔离、可取消且不自动重试。 */
function createDesktopController(options) {
  const {
    platform,
    screen,
    driver,
    validate,
    createRunner,
    emit,
    setContentProtection = () => {},
    getWindowHandle,
    setInputPassthrough = () => {},
    isWindowFocused = () => false,
    inputPassthroughAvailable = () => true,
    captureLimit = MAX_CAPTURE_CHARS,
  } = options
  if (typeof screen?.bounds !== 'function' || typeof screen?.frame !== 'function') {
    throw new Error('桌面截屏模块不可用')
  }
  if (typeof driver?.move !== 'function' || typeof driver?.type !== 'function') {
    throw new Error('桌面输入模块不可用')
  }
  if (typeof validate !== 'function' || typeof createRunner !== 'function') {
    throw new Error('OpenSky 动作内核不可用')
  }

  let current
  const activeWorks = new Set()
  let busy = false
  const boundsRef = { value: undefined }
  const safeEmit = (event) => {
    try {
      emit(event)
    } catch {
      // 窗口销毁后发送通道可能已经断开，下一次 stop 会重置状态。
    }
  }
  const wrappedDriver = wrapDriver(driver, safeEmit, boundsRef, {
    setInputPassthrough,
    isWindowFocused,
    inputPassthroughAvailable,
  })
  const runner = createRunner({ driver: wrappedDriver, screen, platform })

  function state() {
    if (current === undefined) return { active: false, agentEnabled: false, bounds: undefined }
    return {
      active: true,
      agentEnabled: current.agentEnabled,
      bounds: current.bounds,
      capabilities: current.capabilities,
    }
  }
  function signalOf() {
    const controller = new AbortController()
    activeWorks.add(controller)
    return controller
  }
  function finishWork(controller) {
    activeWorks.delete(controller)
  }
  function checkedSession(sessionId) {
    if (current === undefined || typeof sessionId !== 'string' || current.id !== sessionId) {
      throw new Error('桌面操控会话已结束或无效')
    }
    return current
  }
  function abortWork() {
    for (const controller of activeWorks) {
      controller.abort(new DOMException('Request cancelled', 'AbortError'))
    }
  }

  async function start(payload) {
    if (payload?.consent !== true) throw new Error('必须先确认允许桌面截屏和鼠标键盘控制')
    if (current !== undefined) throw new Error('已有桌面操控会话正在运行')
    let bounds
    try {
      bounds = await screen.bounds()
      if (![bounds.width, bounds.height].every((value) => Number.isFinite(value) && value > 0)) {
        throw new Error('无法读取当前主屏幕尺寸')
      }
      const probe = await screen.frame()
      if (typeof probe !== 'string' || !probe.startsWith('data:image/') || probe.length > captureLimit) {
        throw new Error('桌面截屏不可用或图像超过限制')
      }
    } catch (error) {
      throw new Error(`无法开启桌面操控：${errorMessage(error)}`)
    }

    const session = {
      id: randomBytes(24).toString('hex'),
      bounds,
      agentEnabled: false,
      capabilities: {
        platform,
        manual: true,
        agent: true,
        contentProtected: platform === 'win32' || platform === 'darwin',
        inputPassthrough: inputPassthroughAvailable(),
      },
    }
    try {
      setContentProtection(true)
      if (platform === 'win32' && typeof driver.leftOut === 'function' && typeof getWindowHandle === 'function') {
        const handle = getWindowHandle()
        session.capabilities.contentProtected = Boolean(handle && driver.leftOut(handle))
      }
    } catch {
      session.capabilities.contentProtected = false
    }
    current = session
    safeEmit({ type: 'state', ...state() })
    return { sessionId: session.id, ...state() }
  }

  async function stop(sessionId) {
    if (current === undefined) return state()
    if (sessionId !== undefined) checkedSession(sessionId)
    abortWork()
    current = undefined
    busy = false
    boundsRef.value = undefined
    try {
      setContentProtection(false)
    } catch {
      // 窗口已经销毁时不需要再次恢复捕获保护。
    }
    safeEmit({ type: 'state', active: false, agentEnabled: false })
    return state()
  }

  async function setAgentEnabled(sessionId, enabled) {
    const session = checkedSession(sessionId)
    if (typeof enabled !== 'boolean') throw new Error('AI 操控开关必须是布尔值')
    if (!enabled) abortWork()
    session.agentEnabled = enabled
    safeEmit({ type: 'state', ...state() })
    return state()
  }

  async function capture(sessionId) {
    const session = checkedSession(sessionId)
    const controller = signalOf()
    try {
      const image = await screen.frame(controller.signal)
      if (typeof image !== 'string' || !/^data:image\/(?:jpeg|png);base64,/.test(image)) {
        throw new Error('桌面截屏没有返回有效图片')
      }
      if (image.length > captureLimit) throw new Error('桌面截图超过允许大小')
      return { image, bounds: session.bounds }
    } finally {
      finishWork(controller)
    }
  }

  async function act(payload) {
    const session = checkedSession(payload?.sessionId)
    const actor = payload?.actor
    if (actor !== 'manual' && actor !== 'agent') throw new Error('桌面动作来源无效')
    if (actor === 'agent' && !session.agentEnabled) throw new Error('尚未允许 AI 操控桌面')
    if (busy) throw new Error('上一批桌面动作仍在执行')
    const steps = cloneSteps(payload?.steps)
    validate(steps)
    const risky = steps.some((step) => step.effect !== 'none')
    if (actor === 'agent' && risky && payload?.confirmed !== true) {
      throw new Error('该批动作包含高风险操作，必须先让用户确认')
    }
    if (actor === 'manual' && risky) throw new Error('手动控制不接受高风险 effect')
    const bounds = await screen.bounds()
    checkedSession(payload.sessionId)
    boundsRef.value = bounds
    const controller = signalOf()
    busy = true
    try {
      await runner.act(steps, { signal: controller.signal, bounds })
      return { ok: true }
    } finally {
      busy = false
      finishWork(controller)
      boundsRef.value = undefined
    }
  }

  function cancel(sessionId) {
    checkedSession(sessionId)
    abortWork()
  }

  function getPrimaryScreenNumber() {
    if (typeof driver.primaryScreen !== 'function') return undefined
    try {
      return driver.primaryScreen()
    } catch {
      return undefined
    }
  }

  return {
    start,
    stop,
    capture,
    act,
    cancel,
    setAgentEnabled,
    getPrimaryScreenNumber,
    state,
  }
}

function loadOpenSkyRuntime(root) {
  const commands = require(`${root}/commands.js`)
  const { createScreen } = require(`${root}/headless/capture.js`)
  const { createRunner } = require(`${root}/headless/runner.js`)
  const driver = process.platform === 'linux'
    ? require(`${root}/linux.js`).linux()
    : require(`${root}/native.js`)
  const share = require(`${root}/share.js`)
  return { screen: createScreen(), driver, validate: commands.validate, createRunner, primarySource: share.primarySource }
}

function sameOrigin(url, origin) {
  try {
    return new URL(url).origin === new URL(origin).origin
  } catch {
    return false
  }
}

/** 把桌面内核挂到 Electron 主进程；只信任本地壳主帧，窗口销毁或整页刷新即自动停机。 */
function installDesktopControl(options) {
  const {
    ipcMain,
    session,
    desktopCapturer,
    electronScreen,
    localOrigin,
    runtimeRoot,
  } = options
  let win
  let runtime
  let controller
  let handlersInstalled = false
  let mediaInstalled = false

  function send(channel, payload) {
    if (!win || win.isDestroyed()) return
    win.webContents.send(`std-desktop:${channel}`, payload)
  }
  function ensureRuntime() {
    if (runtime !== undefined) return runtime
    runtime = loadOpenSkyRuntime(runtimeRoot)
    return runtime
  }
  function ensureController() {
    if (controller !== undefined) return controller
    const loaded = ensureRuntime()
    controller = createDesktopController({
      platform: process.platform,
      screen: loaded.screen,
      driver: loaded.driver,
      validate: loaded.validate,
      createRunner: loaded.createRunner,
      emit: (event) => send('event', event),
      setContentProtection: (enabled) => {
        if (win && !win.isDestroyed()) win.setContentProtection(Boolean(enabled))
      },
      getWindowHandle: () => (win && !win.isDestroyed() ? win.getNativeWindowHandle() : undefined),
      setInputPassthrough: (enabled) => {
        if (win && !win.isDestroyed() && typeof win.setIgnoreMouseEvents === 'function') {
          win.setIgnoreMouseEvents(Boolean(enabled), { forward: false })
        }
      },
      isWindowFocused: () => Boolean(win && !win.isDestroyed() && win.isFocused()),
      inputPassthroughAvailable: () => Boolean(
        process.platform !== 'linux'
        && win
        && !win.isDestroyed()
        && typeof win.setIgnoreMouseEvents === 'function'
      ),
    })
    return controller
  }
  function trusted(event) {
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) {
      return false
    }
    return sameOrigin(event.senderFrame.url, localOrigin)
  }
  function assertTrusted(event) {
    if (!trusted(event)) throw new Error('仅允许本地桌面壳使用桌面操控')
  }
  async function primarySource() {
    const loaded = ensureRuntime()
    if (!controller?.state().active) return undefined
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
    const primary = electronScreen.getPrimaryDisplay()
    return loaded.primarySource(sources, primary.id, controller.getPrimaryScreenNumber())
  }
  function attachWindow(nextWindow) {
    if (win && !win.isDestroyed()) void controller?.stop().catch(() => {})
    win = nextWindow
    controller = undefined
    win.on('closed', () => {
      const previous = controller
      controller = undefined
      win = undefined
      void previous?.stop().catch(() => {})
    })
    win.webContents.on('did-start-loading', () => {
      void controller?.stop().catch(() => {})
    })
  }
  function installHandlers() {
    if (handlersInstalled) return
    handlersInstalled = true
    ipcMain.handle('std-desktop:start', (event, payload) => {
      assertTrusted(event)
      return ensureController().start(payload)
    })
    ipcMain.handle('std-desktop:stop', (event, sessionId) => {
      assertTrusted(event)
      return ensureController().stop(sessionId)
    })
    ipcMain.handle('std-desktop:capture', (event, sessionId) => {
      assertTrusted(event)
      return ensureController().capture(sessionId)
    })
    ipcMain.handle('std-desktop:act', (event, payload) => {
      assertTrusted(event)
      return ensureController().act(payload)
    })
    ipcMain.handle('std-desktop:cancel', (event, sessionId) => {
      assertTrusted(event)
      return ensureController().cancel(sessionId)
    })
    ipcMain.handle('std-desktop:set-agent', (event, payload) => {
      assertTrusted(event)
      return ensureController().setAgentEnabled(payload?.sessionId, payload?.enabled)
    })
  }
  function installDisplayMedia() {
    if (mediaInstalled) return
    mediaInstalled = true
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      if (!win || win.isDestroyed() || request.frame !== win.webContents.mainFrame || !controller?.state().active) {
        callback({})
        return
      }
      try {
        const source = await primarySource()
        callback(source ? { video: source } : {})
      } catch {
        callback({})
      }
    }, { useSystemPicker: false })
  }

  installHandlers()
  installDisplayMedia()
  return {
    attachWindow,
    state: () => controller?.state(),
    primarySource,
    stop: () => controller?.stop(),
  }
}

module.exports = { createDesktopController, installDesktopControl, loadOpenSkyRuntime, pointerOf }
