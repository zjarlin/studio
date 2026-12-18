import { expect, test } from 'bun:test'
import { effectScope } from 'vue'
import {
  createBrowserControl,
  type BrowserBridge,
  type BrowserBridgeEvent,
} from '../frontend/components/page-agent/browser-control.ts'

function fakeBridge() {
  const listeners = new Set<(event: BrowserBridgeEvent) => void>()
  const calls: Array<Record<string, unknown>> = []
  let active = false
  let agentEnabled = false
  const state = () => ({
    active,
    agentEnabled,
    capabilities: { browser: 'electron', tabs: false, selectedBy: 'dom-ref' },
  })
  const emit = (event: BrowserBridgeEvent) => {
    for (const listener of listeners) listener(event)
  }
  const bridge: BrowserBridge = {
    version: 1,
    async start() {
      active = true
      return { sessionId: 'browser-1', ...state() }
    },
    async stop() {
      active = false
      agentEnabled = false
      calls.push({ method: 'stop' })
      return state()
    },
    async capture() {
      return {
        image: 'data:image/jpeg;base64,QUJD',
        viewport: { width: 1000, height: 800 },
        page: { url: 'https://example.test/', title: 'Example' },
      }
    },
    async observe() {
      return {
        image: 'data:image/jpeg;base64,QUJD',
        viewport: { width: 1000, height: 800 },
        page: { url: 'https://example.test/', title: 'Example' },
        elements: [{ ref: 'r0', tag: 'button', role: 'button', label: '保存', x: 500, y: 500, disabled: false }],
      }
    },
    async act(payload) {
      calls.push({ method: 'act', ...payload })
      if (payload.action.action === 'navigate') {
        emit({ type: 'pointer', x: 500, y: 500 })
      } else if (payload.action.action === 'click') {
        emit({ type: 'pointer', x: 500, y: 500 })
        emit({ type: 'tap', x: 500, y: 500 })
      }
      return { ok: true }
    },
    async cancel() {},
    async setAgentEnabled(payload) {
      agentEnabled = payload.enabled
      return state()
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return { bridge, calls, emit }
}

test('浏览器工具只在会话与 AI 开关都开启后出现，观察返回图片和 DOM ref', async () => {
  const { bridge, calls } = fakeBridge()
  const control = effectScope().run(() => createBrowserControl(bridge))!
  await control.start()
  expect(control.agentTools()).toEqual([])
  await control.setAgentEnabled(true)
  const tools = control.agentTools()
  expect(tools.map((tool) => tool.name)).toEqual(['browser_observe', 'browser_act'])
  const observed = await tools[0]!.execute({}, new AbortController().signal) as {
    __pageAgentContent: boolean
    content: Array<{ type: string; text?: string; data?: string }>
  }
  expect(observed.__pageAgentContent).toBe(true)
  expect(observed.content[0]?.text).toContain('https://example.test/')
  expect(observed.content[0]?.text).toContain('保存')
  expect(observed.content[1]).toMatchObject({ type: 'image', data: 'QUJD' })
  expect(calls).toEqual([])
  control.dispose()
})

test('浏览器动作默认逐次确认，高风险始终确认，虚拟指针由桥事件驱动', async () => {
  const { bridge, calls } = fakeBridge()
  const control = effectScope().run(() => createBrowserControl(bridge))!
  await control.start()
  await control.setAgentEnabled(true)
  const tools = control.agentTools()
  const pending = tools[1]!.execute(
    { action: 'click', ref: 'r0', effect: 'none' },
    new AbortController().signal,
  )
  expect(control.approval.value?.action).toBe('click')
  control.approve()
  await pending
  expect(calls.some((call) => call.method === 'act')).toBe(true)
  expect(control.cursor.value).toMatchObject({ x: 500, y: 500, visible: true })
  expect(control.tapCount.value).toBe(1)

  control.autoApprove.value = true
  const risky = control.act({ action: 'click', ref: 'r0', effect: 'pay' }, 'agent')
  expect(control.approval.value?.action).toBe('click')
  control.reject()
  await expect(risky).rejects.toThrow('拒绝')
  await expect(control.act({ action: 'navigate', url: 'javascript:alert(1)' }, 'manual')).rejects.toThrow('http/https')
  control.dispose()
})

test('等待确认时 AbortSignal 会关闭确认框且不执行浏览器动作', async () => {
  const { bridge, calls } = fakeBridge()
  const control = effectScope().run(() => createBrowserControl(bridge))!
  await control.start()
  await control.setAgentEnabled(true)
  const tools = control.agentTools()
  const abort = new AbortController()
  const pending = tools[1]!.execute(
    { action: 'click', ref: 'r0', effect: 'none' },
    abort.signal,
  )
  expect(control.approval.value?.action).toBe('click')
  abort.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(control.approval.value).toBeUndefined()
  expect(calls.some((call) => call.method === 'act')).toBe(false)
  control.dispose()
})
