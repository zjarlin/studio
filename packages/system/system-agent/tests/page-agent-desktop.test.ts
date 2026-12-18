import { expect, test } from 'bun:test'
import { effectScope } from 'vue'
import { createDesktopControl, type DesktopBridge, type DesktopBridgeEvent } from '../frontend/components/page-agent/desktop-control.ts'

function fakeBridge() {
  const listeners = new Set<(event: DesktopBridgeEvent) => void>()
  const calls: Array<Record<string, unknown>> = []
  let active = false
  let agentEnabled = false
  const bounds = { x: 0, y: 0, width: 1600, height: 900 }
  const state = () => ({
    active,
    agentEnabled,
    bounds,
    capabilities: { platform: 'win32', manual: true, agent: true, contentProtected: true, inputPassthrough: true },
  })
  const emit = (event: DesktopBridgeEvent) => {
    for (const listener of listeners) listener(event)
  }
  const bridge: DesktopBridge = {
    version: 1,
    async start() {
      active = true
      return { sessionId: 'session-1', ...state() }
    },
    async stop() {
      active = false
      agentEnabled = false
      calls.push({ method: 'stop' })
      return state()
    },
    async capture() {
      return { image: 'data:image/jpeg;base64,QUJD', bounds }
    },
    async act(payload) {
      calls.push({ method: 'act', ...payload })
      for (const step of payload.steps) {
        if (step.x !== undefined && step.y !== undefined) {
          emit({ type: 'pointer', x: step.x, y: step.y })
          emit({ type: 'tap', x: step.x, y: step.y })
        }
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

test('桌面工具只在会话和 AI 开关同时开启后出现，截图按受控图片信封返回', async () => {
  const { bridge, calls } = fakeBridge()
  const control = effectScope().run(() => createDesktopControl(bridge))!
  expect(control.available.value).toBe(true)
  await control.start()
  expect(control.active.value).toBe(true)
  expect(control.agentTools()).toEqual([])
  await control.setAgentEnabled(true)
  const tools = control.agentTools()
  expect(tools.map((tool) => tool.name)).toEqual(['desktop_observe', 'desktop_act'])

  const observed = await tools[0]!.execute({}, new AbortController().signal) as {
    __pageAgentContent: boolean
    content: Array<{ type: string }>
  }
  expect(observed.__pageAgentContent).toBe(true)
  expect(observed.content[0]?.type).toBe('text')
  expect(observed.content[1]).toMatchObject({ type: 'image', mimeType: 'image/jpeg', data: 'QUJD' })

  const pending = tools[1]!.execute(
    { steps: [{ action: 'click', x: 500, y: 400, effect: 'none' }] },
    new AbortController().signal
  )
  expect(control.approval.value).toBeDefined()
  control.approve()
  await pending
  expect(calls.some((call) => call.method === 'act' && call.actor === 'agent')).toBe(true)
})

test('自动允许只跳过普通动作，高风险 effect 仍必须确认；停止会清空会话', async () => {
  const { bridge, calls } = fakeBridge()
  const control = effectScope().run(() => createDesktopControl(bridge))!
  await control.start()
  await control.setAgentEnabled(true)
  control.autoApprove.value = true
  const risky = control.act([
    { action: 'click', x: 100, y: 100, effect: 'delete' },
  ], 'agent')
  expect(control.approval.value?.steps).toHaveLength(1)
  control.reject()
  await expect(risky).rejects.toThrow('拒绝')
  expect(calls.some((call) => call.method === 'act')).toBe(false)

  await control.stop()
  expect(control.active.value).toBe(false)
  expect(control.agentTools()).toEqual([])
  expect(calls.some((call) => call.method === 'stop')).toBe(true)
  control.dispose()
})
