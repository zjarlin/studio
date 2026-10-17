import assert from 'node:assert/strict'
import test from 'node:test'
import { clearKernel, registerPlugin } from './registry.mjs'
import {
  commandContributions,
  keybindingsOf,
  matchCommand,
  normalizeKeybinding,
  resolveCommand
} from './commands.mjs'

const commandPlugin = (id, assets) => ({
  id,
  name: `插件 ${id}`,
  version: '1.0.0',
  revision: 'r1',
  assets: assets.map(([key, payload]) => ({ kind: 'command', key, revision: 'r1', payload }))
})

test('快捷键归一化与书写顺序、大小写无关', () => {
  assert.deepEqual(normalizeKeybinding('Ctrl+K'), { key: 'k', modifiers: ['ctrl'] })
  assert.deepEqual(normalizeKeybinding('ctrl+k'), { key: 'k', modifiers: ['ctrl'] })
  // 修饰键顺序可以不同：解析结果与书写顺序无关。
  assert.deepEqual(normalizeKeybinding('Shift+Ctrl+K'), { key: 'k', modifiers: ['ctrl', 'shift'] })
  // Cmd 与 Meta 视为同一修饰键。
  assert.deepEqual(normalizeKeybinding('Cmd+K'), { key: 'k', modifiers: ['meta'] })
  assert.deepEqual(normalizeKeybinding('Meta+K'), { key: 'k', modifiers: ['meta'] })
  assert.deepEqual(normalizeKeybinding('Ctrl+Shift+P'), { key: 'p', modifiers: ['ctrl', 'shift'] })
  assert.equal(normalizeKeybinding(''), undefined)
  assert.equal(normalizeKeybinding('  '), undefined)
})

test('一条命令可声明主备两组快捷键并保留显示文本', () => {
  const bindings = keybindingsOf({ keybinding: 'Ctrl+K', keybindings: ['Cmd+K', 'ctrl+k'] })

  assert.deepEqual(bindings, [
    { key: 'k', modifiers: ['ctrl'], text: 'Ctrl+K' },
    { key: 'k', modifiers: ['meta'], text: 'Cmd+K' }
  ])
})

test('命令贡献按 order 稳定排序，同序按 key 升序', () => {
  clearKernel()
  registerPlugin(
    commandPlugin('a', [
      ['command.z', { command: 'z', title: 'Z', keybinding: 'Ctrl+Z', order: 20 }],
      ['command.a', { command: 'a', title: 'A', keybinding: 'Ctrl+A', order: 10 }],
      ['command.b', { command: 'b', title: 'B', keybinding: 'Ctrl+B' }]
    ])
  )

  assert.deepEqual(commandContributions().map((item) => item.key), ['command.a', 'command.z', 'command.b'])
})

test('按键匹配命中对应命令，修饰键必须完全一致', () => {
  clearKernel()
  registerPlugin(
    commandPlugin('a', [
      ['command.search', { command: 'menu.search', title: '菜单搜索', keybinding: 'Ctrl+K' }]
    ])
  )
  const commands = commandContributions()

  assert.equal(matchCommand(commands, { key: 'k', ctrlKey: true })?.command, 'menu.search')
  // meta 与 ctrl 不等价，避免 Mac 与 Windows 语义混淆。
  assert.equal(matchCommand(commands, { key: 'k', metaKey: true }), undefined)
  assert.equal(matchCommand(commands, { key: 'k' }), undefined)
  assert.equal(matchCommand(commands, { key: 'k', ctrlKey: true, shiftKey: true }), undefined)
})

test('备用快捷键同样参与匹配', () => {
  clearKernel()
  registerPlugin(
    commandPlugin('a', [
      [
        'command.search',
        { command: 'menu.search', title: '菜单搜索', keybinding: 'Ctrl+K', keybindings: ['Cmd+K'] }
      ]
    ])
  )
  const commands = commandContributions()

  assert.equal(matchCommand(commands, { key: 'k', ctrlKey: true })?.command, 'menu.search')
  assert.equal(matchCommand(commands, { key: 'k', metaKey: true })?.command, 'menu.search')
})

test('同一按键绑定多个命令时取排序最前者', () => {
  clearKernel()
  registerPlugin(
    commandPlugin('a', [
      ['command.late', { command: 'late', title: 'L', keybinding: 'Ctrl+K', order: 90 }],
      ['command.first', { command: 'first', title: 'F', keybinding: 'Ctrl+K', order: 10 }]
    ])
  )

  assert.equal(matchCommand(commandContributions(), { key: 'k', ctrlKey: true })?.command, 'first')
})

test('按命令标识解析贡献', () => {
  clearKernel()
  registerPlugin(commandPlugin('a', [['command.search', { command: 'menu.search', title: '菜单搜索' }]]))

  assert.equal(resolveCommand(commandContributions(), 'menu.search')?.title, '菜单搜索')
  assert.equal(resolveCommand(commandContributions(), 'missing'), undefined)
  assert.equal(resolveCommand(commandContributions(), ''), undefined)
})

test('停用插件不贡献命令', () => {
  clearKernel()
  registerPlugin({ ...commandPlugin('a', [['command.search', { command: 'menu.search', keybinding: 'Ctrl+K' }]]), enabled: false })

  assert.deepEqual(commandContributions(), [])
})
