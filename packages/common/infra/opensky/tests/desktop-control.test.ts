import { afterAll, expect, test } from 'bun:test'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const runtimeFixture = await mkdtemp(join(tmpdir(), 'desktop-control-fixture-'))
await cp(join(import.meta.dir, '..', 'desktop', 'desktop-control.cjs'), join(runtimeFixture, 'desktop-control.cjs'))
await cp(join(import.meta.dir, '..', 'vendor', 'opensky', 'app'), join(runtimeFixture, 'opensky'), { recursive: true })
const requireFixture = createRequire(join(runtimeFixture, 'load.cjs'))
const { createDesktopController } = requireFixture(join(runtimeFixture, 'desktop-control.cjs'))
const { validate } = requireFixture(join(runtimeFixture, 'opensky', 'commands.js'))
const { createRunner } = requireFixture(join(runtimeFixture, 'opensky', 'headless', 'runner.js'))

afterAll(async () => {
  await rm(runtimeFixture, { recursive: true, force: true })
})

function fixture(options: { platform?: string } = {}) {
  const bounds = { x: 0, y: 0, width: 1000, height: 1000 }
  let cursor = { x: 0, y: 0 }
  const calls: string[] = []
  const events: Array<Record<string, unknown>> = []
  let protectedValue = false
  let focused = false
  const passthrough: boolean[] = []
  const screen = {
    bounds: async () => bounds,
    cursor: async () => ({ ...cursor }),
    frame: async () => 'data:image/jpeg;base64,AAAA',
  }
  const driver = {
    active: () => 'window-1',
    typing: () => false,
    pressing: () => false,
    async move(point: { x: number; y: number }) {
      calls.push(`move:${point.x},${point.y}`)
      cursor = { ...point }
    },
    async click(point: { x: number; y: number }, button: string, count: number) {
      calls.push(`click:${point.x},${point.y}:${button}:${count}`)
      cursor = { ...point }
    },
    async scroll(dy: number) {
      calls.push(`scroll:${dy}`)
    },
    async press(value: string) {
      calls.push(`press:${value}`)
    },
    async type(value: string) {
      calls.push(`type:${value}`)
    },
  }
  const desktop = createDesktopController({
    platform: options.platform ?? 'win32',
    screen,
    driver,
    validate,
    createRunner: (input: Record<string, unknown>) => createRunner({ ...input, delay: async () => {} }),
    emit: (event: Record<string, unknown>) => events.push(event),
    setContentProtection: (enabled: boolean) => { protectedValue = enabled },
    getWindowHandle: () => Buffer.alloc(8),
    setInputPassthrough: (enabled: boolean) => { passthrough.push(enabled) },
    isWindowFocused: () => focused,
    inputPassthroughAvailable: () => true,
  })
  return {
    desktop, screen, driver, bounds, calls, events,
    protected: () => protectedValue,
    focused: (value: boolean) => { focused = value },
    passthrough,
  }
}

test('桌面会话需显式同意，AI 开关关闭时拒绝动作且手动操作可用', async () => {
  const { desktop, calls, protected: protectedValue } = fixture()
  await expect(desktop.start({ consent: false })).rejects.toThrow('必须先确认')
  const started = await desktop.start({ consent: true })
  expect(started.active).toBe(true)
  expect(protectedValue()).toBe(true)

  const step = [{ action: 'click', x: 500, y: 500 }]
  await expect(desktop.act({ sessionId: started.sessionId, actor: 'agent', steps: step }))
    .rejects.toThrow('尚未允许 AI')
  await expect(desktop.act({ sessionId: started.sessionId, actor: 'manual', steps: step }))
    .resolves.toEqual({ ok: true })
  expect(calls.some((call) => call.startsWith('click:500,500'))).toBe(true)

  await desktop.setAgentEnabled(started.sessionId, true)
  await desktop.act({ sessionId: started.sessionId, actor: 'agent', steps: step })
  await desktop.stop(started.sessionId)
  expect(protectedValue()).toBe(false)
})

test('整批校验发生在第一次真实输入之前', async () => {
  const { desktop, calls } = fixture()
  const started = await desktop.start({ consent: true })
  await expect(desktop.act({
    sessionId: started.sessionId,
    actor: 'manual',
    steps: [
      { action: 'move', x: 100, y: 100 },
      { action: 'click', x: 2000, y: 500 },
    ],
  })).rejects.toThrow('Invalid position')
  expect(calls).toEqual([])
})

test('OpenSky runner 执行动作时发出归一化虚拟指针事件', async () => {
  const { desktop, events } = fixture()
  const started = await desktop.start({ consent: true })
  await desktop.act({
    sessionId: started.sessionId,
    actor: 'manual',
    steps: [{ action: 'click', x: 250, y: 750 }],
  })
  const pointerEvents = events.filter((event) => event.type === 'pointer')
  expect(pointerEvents.length).toBeGreaterThan(0)
  expect(pointerEvents.at(-1)).toMatchObject({ x: 250, y: 750 })
  expect(events.some((event) => event.type === 'tap' && event.x === 250 && event.y === 750)).toBe(true)
})

test('取消会阻断批次中的后续点击，不自动重试', async () => {
  const { desktop, driver, calls } = fixture()
  const started = await desktop.start({ consent: true })
  driver.move = async (point: { x: number; y: number }) => {
    calls.push(`move:${point.x},${point.y}`)
    desktop.cancel(started.sessionId)
  }
  await expect(desktop.act({
    sessionId: started.sessionId,
    actor: 'manual',
    steps: [
      { action: 'move', x: 200, y: 200 },
      { action: 'click', x: 300, y: 300 },
    ],
  })).rejects.toThrow(/Cancel/)
  expect(calls.filter((call) => call.startsWith('click:'))).toEqual([])
})

test('高风险 effect 必须显式确认，停止后旧会话立即失效', async () => {
  const { desktop } = fixture()
  const started = await desktop.start({ consent: true })
  await desktop.setAgentEnabled(started.sessionId, true)
  const risky = [{ action: 'click', x: 100, y: 100, effect: 'delete' }]
  await expect(desktop.act({
    sessionId: started.sessionId,
    actor: 'agent',
    steps: risky,
  })).rejects.toThrow('高风险')
  await expect(desktop.act({
    sessionId: started.sessionId,
    actor: 'agent',
    steps: risky,
    confirmed: true,
  })).resolves.toEqual({ ok: true })
  await desktop.stop(started.sessionId)
  await expect(desktop.capture(started.sessionId)).rejects.toThrow('已结束或无效')
})

test('输入前开启鼠标穿透，助手窗口仍持键盘焦点时拒绝键盘注入', async () => {
  const { desktop, calls, focused, passthrough } = fixture()
  const started = await desktop.start({ consent: true })
  await desktop.act({
    sessionId: started.sessionId,
    actor: 'manual',
    steps: [{ action: 'click', x: 500, y: 500 }],
  })
  expect(passthrough).toContain(true)
  expect(passthrough.at(-1)).toBe(false)

  focused(true)
  await expect(desktop.act({
    sessionId: started.sessionId,
    actor: 'manual',
    steps: [{ action: 'type', text: 'a' }],
  })).rejects.toThrow('键盘焦点')
  expect(calls.some((call) => call.startsWith('type:'))).toBe(false)

  focused(false)
  await desktop.act({
    sessionId: started.sessionId,
    actor: 'manual',
    steps: [{ action: 'type', text: 'a' }],
  })
  expect(calls).toContain('type:a')
})

test('复制到桌面壳后的 OpenSky 模块按 CommonJS 可直接加载', async () => {
  const root = await mkdtemp(join(tmpdir(), 'opensky-runtime-'))
  try {
    await cp(join(import.meta.dir, '..', 'vendor', 'opensky', 'app'), join(root, 'app'), { recursive: true })
    await writeFile(join(root, 'package.json'), '{"name":"desktop-runtime-check","private":true}\n')
    const result = spawnSync(process.execPath, ['-e', [
      "require('./app/commands.js')",
      "require('./app/headless/capture.js')",
      "require('./app/headless/runner.js')",
      "require('./app/share.js')",
    ].join(';')], { cwd: root, encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
