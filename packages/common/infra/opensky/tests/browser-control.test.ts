import { expect, test } from 'bun:test'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createBrowserController, isHttpUrl, normalizeAction } = require('../desktop/browser-control.cjs')

function browserFixture(options: { typeTargetError?: string; initialUrl?: string } = {}) {
  const commands: Array<{ method: string; params: Record<string, unknown> }> = []
  const events: Array<Record<string, unknown>> = []
  let attached = false
  let destroyed = false
  let closedListener: (() => void) | undefined
  let openHandler: ((details: { url: string }) => { action: 'deny' }) | undefined
  const page = { url: options.initialUrl ?? 'https://example.test/page', title: 'Example', width: 1000, height: 800 }
  const loads: string[] = []

  const webContents = {
    debugger: {
      isAttached: () => attached,
      attach: () => { attached = true },
      detach: () => { attached = false },
      async sendCommand(method: string, params: Record<string, unknown> = {}) {
        commands.push({ method, params })
        if (method === 'Page.captureScreenshot') return { data: 'QUJD' }
        if (method === 'Runtime.evaluate') {
          const expression = String(params.expression)
          if (expression.includes("const selector = 'a[href]")) {
            return { result: { value: {
              url: page.url,
              title: page.title,
              viewport: { width: page.width, height: page.height },
              scroll: { x: 0, y: 0 },
              elements: [{ ref: 'r0', tag: 'button', role: 'button', label: '保存', x: 500, y: 500, disabled: false }],
            } } }
          }
          if (expression.includes('document.elementFromPoint')) {
            return { result: { value: { ok: true, x: 500, y: 400, nx: 500, ny: 500 } } }
          }
          if (expression.includes('scrollIntoView')) return { result: { value: { ok: true } } }
          if (expression.includes("const textTypes = ['text'")) {
            return { result: { value: options.typeTargetError ? { error: options.typeTargetError } : { ok: true } } }
          }
          if (expression.includes('data-opensky-ref') && expression.includes('dispatchEvent')) {
            return { result: { value: { ok: true } } }
          }
          return { result: { value: { url: page.url, title: page.title, viewport: { width: page.width, height: page.height }, scroll: { x: 0, y: 0 } } } }
        }
        return {}
      },
    },
    getURL: () => page.url,
    loadURL: async (url: string) => { loads.push(url); page.url = url },
    isLoading: () => false,
    stop: () => {},
    reload: () => {},
    setWindowOpenHandler: (handler: NonNullable<typeof openHandler>) => { openHandler = handler },
    navigationHistory: { goBack: () => {}, goForward: () => {} },
  }
  const win = {
    webContents,
    show: () => {},
    destroy: () => { destroyed = true; closedListener?.(); openHandler = undefined },
    isDestroyed: () => destroyed,
    once: (event: string, callback: () => void) => { if (event === 'closed') closedListener = callback },
  }
  const controller = createBrowserController({
    createWindow: () => win,
    emit: (event: Record<string, unknown>) => events.push(event),
    delay: async () => {},
  })
  return { controller, commands, events, webContents, win, closed: () => closedListener?.(), page, loads }
}

test('浏览器会话需显式同意，启动后连接 CDP 且默认关闭 AI 操作', async () => {
  const { controller, commands } = browserFixture()
  await expect(controller.start({ consent: false })).rejects.toThrow('必须先确认')
  const started = await controller.start({ consent: true })
  expect(started.active).toBe(true)
  expect(started.agentEnabled).toBe(false)
  expect(started.capabilities.browser).toBe('electron')
  expect(commands.map((item) => item.method)).toEqual(['Page.enable', 'Runtime.enable'])
  await controller.stop(started.sessionId)
})

test('真实 Electron 空白窗口先载入 about:blank，再连接 CDP', async () => {
  const { controller, commands, loads, page } = browserFixture({ initialUrl: '' })
  const started = await controller.start({ consent: true })
  expect(loads).toEqual(['about:blank'])
  expect(page.url).toBe('about:blank')
  expect(commands.map((item) => item.method)).toEqual(['Page.enable', 'Runtime.enable'])
  await controller.stop(started.sessionId)
})

test('观察返回截图和 DOM 交互元素，截图轮询返回当前页面', async () => {
  const { controller } = browserFixture()
  const started = await controller.start({ consent: true })
  const observation = await controller.observe(started.sessionId)
  expect(observation.image).toStartWith('data:image/jpeg;base64,')
  expect(observation.page).toEqual({ url: 'https://example.test/page', title: 'Example' })
  expect(observation.elements[0]).toMatchObject({ ref: 'r0', label: '保存', x: 500, y: 500 })
  const captured = await controller.capture(started.sessionId)
  expect(captured.page.url).toBe('https://example.test/page')
  await controller.stop(started.sessionId)
})

test('click/type/press 使用浏览器 DOM 输入事件并发送虚拟指针，不触碰系统输入驱动', async () => {
  const { controller, commands, events } = browserFixture()
  const started = await controller.start({ consent: true })
  await expect(controller.act({ sessionId: started.sessionId, actor: 'agent', action: { action: 'click', ref: 'r0' } }))
    .rejects.toThrow('尚未允许 AI')
  await controller.setAgentEnabled(started.sessionId, true)
  await controller.act({ sessionId: started.sessionId, actor: 'agent', action: { action: 'click', ref: 'r0' } })
  await controller.act({ sessionId: started.sessionId, actor: 'agent', action: { action: 'type', ref: 'r0', text: 'hello', clear: true } })
  await controller.act({ sessionId: started.sessionId, actor: 'agent', action: { action: 'press', key: 'Enter' } })
  expect(commands.some((item) => item.method === 'Input.dispatchMouseEvent' && item.params.type === 'mousePressed')).toBe(true)
  expect(commands.some((item) => item.method === 'Input.insertText' && item.params.text === 'hello')).toBe(true)
  expect(commands.some((item) => item.method === 'Input.dispatchKeyEvent' && item.params.key === 'Enter')).toBe(true)
  expect(events.some((event) => event.type === 'pointer' && event.x === 500 && event.y === 500)).toBe(true)
  expect(events.some((event) => event.type === 'tap')).toBe(true)
  await controller.stop(started.sessionId)
})

test('输入动作先确认目标是文本控件，失败时不会触发点击', async () => {
  const { controller, commands } = browserFixture({ typeTargetError: '目标元素不支持输入文本' })
  const started = await controller.start({ consent: true })
  await controller.setAgentEnabled(started.sessionId, true)
  await expect(controller.act({
    sessionId: started.sessionId,
    actor: 'agent',
    action: { action: 'type', ref: 'r0', text: 'hello' },
  })).rejects.toThrow('不支持输入文本')
  expect(commands.some((item) => item.method === 'Input.dispatchMouseEvent')).toBe(false)
  expect(commands.some((item) => item.method === 'Input.insertText')).toBe(false)
  await controller.stop(started.sessionId)
})

test('浏览动作只接受白名单动作与 http/https 地址，高风险动作校验确认', async () => {
  const { controller, webContents } = browserFixture()
  expect(isHttpUrl('https://example.test')).toBe(true)
  expect(isHttpUrl('javascript:alert(1)')).toBe(false)
  expect(isHttpUrl('file:///etc/passwd')).toBe(false)
  expect(() => normalizeAction({ action: 'eval', code: '1' })).toThrow('不支持')
  expect(() => normalizeAction({ action: 'navigate', url: 'javascript:alert(1)' })).toThrow('http/https')
  const started = await controller.start({ consent: true })
  await controller.setAgentEnabled(started.sessionId, true)
  await expect(controller.act({
    sessionId: started.sessionId,
    actor: 'agent',
    action: { action: 'navigate', url: 'https://example.test/next' },
  })).resolves.toEqual({ ok: true })
  expect(webContents.debugger.isAttached()).toBe(true)
  await expect(controller.act({
    sessionId: started.sessionId,
    actor: 'agent',
    action: { action: 'click', ref: 'r0', effect: 'pay' },
  })).rejects.toThrow('高风险')
  await controller.stop(started.sessionId)
  await expect(controller.capture(started.sessionId)).rejects.toThrow('已结束或无效')
  expect(webContents.debugger.isAttached()).toBe(false)
})

test('浏览器窗口被用户关闭后会结束会话并通知界面', async () => {
  const { controller, events, closed } = browserFixture()
  const started = await controller.start({ consent: true })
  closed()
  expect(controller.state().active).toBe(false)
  expect(events.some((event) => event.type === 'state' && event.active === false)).toBe(true)
  await expect(controller.observe(started.sessionId)).rejects.toThrow('已结束或无效')
})
