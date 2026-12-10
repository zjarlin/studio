// 用假的 `vscode` 模块跑 extension.js 的状态机：
// - 工程未开 → openFolder(forceNewWindow) + 把定位挂起
// - 新窗口 activate → 消费挂起并定位
// - 工程已开  → 只定位，不 openFolder
// - remote     → vscode-remote://ssh-remote+<主机><路径>
import test from 'node:test'
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/** 造一个最小可用的 `vscode` 替身，并把 extension.js 拉起来。 */
function loadExtension() {
  const calls = []
  const state = new Map()
  let folders = []
  const opened = []

  class Uri {
    constructor(o) {
      Object.assign(this, o)
      this.scheme ??= 'file'
      this.authority ??= ''
      this.path ??= ''
    }
    static file(p) {
      return new Uri({ scheme: 'file', path: p })
    }
    static parse(raw) {
      const m = /^([a-z][a-z0-9+.-]*):\/\/([^/]*)(.*)$/i.exec(raw)
      if (!m) return new Uri({ scheme: 'file', path: raw })
      return new Uri({ scheme: m[1], authority: m[2], path: m[3] })
    }
    static from(o) {
      return new Uri(o)
    }
    with(patch) {
      return new Uri({ ...this, ...patch })
    }
    toString() {
      return `${this.scheme}://${this.authority}${this.path}`
    }
  }

  class Position {
    constructor(line, character) {
      this.line = line
      this.character = character
    }
  }
  class Range {
    constructor(a, b) {
      this.start = a
      this.end = b
    }
  }

  const handlers = []
  const vscode = {
    Uri,
    Position,
    Range,
    TextEditorRevealType: { InCenter: 2 },
    commands: {
      async executeCommand(command, ...args) {
        calls.push(['executeCommand', command, String(args[0]), args[1]])
        if (command === 'vscode.openFolder') {
          opened.push(args[0])
          // 模拟「新窗口接管」：当前窗口的 workspaceFolders 换成新的。
          folders = [{ uri: args[0], name: 'root' }]
        }
      },
    },
    workspace: {
      get workspaceFolders() {
        return folders
      },
      async openTextDocument(uri) {
        calls.push(['openTextDocument', uri.toString()])
        return { uri }
      },
    },
    window: {
      registerUriHandler(handler) {
        handlers.push(handler)
        return { dispose() {} }
      },
      async showTextDocument(doc, options) {
        calls.push(['showTextDocument', doc.uri.toString(), options.selection.start.line, options.selection.start.character])
        return { revealRange: () => calls.push(['revealRange']) }
      },
      async showWarningMessage(msg) {
        calls.push(['warn', msg])
      },
      async showErrorMessage(msg) {
        calls.push(['error', msg])
      },
    },
  }

  const ctx = {
    subscriptions: [],
    globalState: {
      get: (k) => state.get(k),
      async update(k, v) {
        if (v === undefined) state.delete(k)
        else state.set(k, v)
      },
    },
  }

  const originalLoad = Module._load
  Module._load = function (request, parent, isMain) {
    if (request === 'vscode') return vscode
    return originalLoad.call(this, request, parent, isMain)
  }
  const extPath = require.resolve('../extension.js')
  delete require.cache[extPath]
  const ext = require(extPath)
  Module._load = originalLoad

  return {
    ext,
    ctx,
    calls,
    state,
    opened,
    get folders() {
      return folders
    },
    setFolders(next) {
      folders = next
    },
    async fire(query) {
      handlers[0].handleUri(new Uri({ scheme: 'vscode', authority: 'zjarlin.zj-opener', path: '/open', query }))
      // handleUri 不返回 promise；等它内部的 await 链走完。
      await new Promise((r) => setTimeout(r, 20))
    },
  }
}

const QUERY =
  'root=%2Frepo&file=ui%2Fsrc%2FA.vue&line=12&column=3'

test('工程未开：openFolder(forceNewWindow) + 挂起定位，activate 后在新窗口定位', async () => {
  const env = loadExtension()
  env.ext.activate(env.ctx)
  await env.fire(QUERY)

  const openFolder = env.calls.find((c) => c[1] === 'vscode.openFolder')
  assert.ok(openFolder, '应调用 vscode.openFolder')
  assert.equal(openFolder[2], 'file:///repo')
  assert.deepEqual(openFolder[3], { forceNewWindow: true }, '必须 forceNewWindow，不能顶掉当前窗口')
  assert.equal(env.state.get('zjOpener.pending')?.file, 'ui/src/A.vue')

  // 新窗口 activate：同一个 ctx（globalState 跨窗口共享）→ 消费 pending 并定位
  const fresh = loadExtension()
  // 复用同一个 globalState 内容，模拟跨窗口
  fresh.state.set('zjOpener.pending', env.state.get('zjOpener.pending'))
  fresh.setFolders([{ uri: { toString: () => 'file:///repo' } }])
  fresh.ext.activate(fresh.ctx)
  await new Promise((r) => setTimeout(r, 20))

  const doc = fresh.calls.find((c) => c[0] === 'openTextDocument')
  assert.equal(doc?.[1], 'file:///repo/ui/src/A.vue')
  const shown = fresh.calls.find((c) => c[0] === 'showTextDocument')
  assert.deepEqual(shown?.slice(2), [11, 2], '行列为 0 基：12:3 → 11:2')
  assert.equal(fresh.state.get('zjOpener.pending'), undefined, 'pending 用完即清')
})

test('工程已开：只定位，不 openFolder、不动窗口', async () => {
  const env = loadExtension()
  env.setFolders([{ uri: { toString: () => 'file:///repo' } }])
  env.ext.activate(env.ctx)
  await env.fire(QUERY)

  assert.equal(env.opened.length, 0, '已开的工程不该再 openFolder')
  assert.equal(env.state.get('zjOpener.pending'), undefined)
  assert.equal(env.calls.find((c) => c[0] === 'openTextDocument')?.[1], 'file:///repo/ui/src/A.vue')
})

test('remote：走 vscode-remote://ssh-remote+<主机><路径>', async () => {
  const env = loadExtension()
  env.ext.activate(env.ctx)
  await env.fire(`root=%2Fopt%2Fapp&file=a.ts&line=1&column=1&remote=okm182`)

  assert.equal(env.opened[0].toString(), 'vscode-remote://ssh-remote+okm182/opt/app')
})

test('只给 root：开工程，不挂定位', async () => {
  const env = loadExtension()
  env.ext.activate(env.ctx)
  await env.fire('root=%2Frepo')

  assert.equal(env.opened[0].toString(), 'file:///repo')
  assert.equal(env.state.get('zjOpener.pending'), undefined)
})

test('缺 root：只提示，不 openFolder', async () => {
  const env = loadExtension()
  env.ext.activate(env.ctx)
  await env.fire('file=a.ts&line=1')

  assert.equal(env.opened.length, 0)
  assert.ok(env.calls.find((c) => c[0] === 'warn'))
})

test('过期的 pending 不消费（不会莫名跳转）', async () => {
  const env = loadExtension()
  env.setFolders([{ uri: { toString: () => 'file:///repo' } }])
  env.state.set('zjOpener.pending', {
    root: 'file:///repo',
    file: 'ui/src/A.vue',
    line: 1,
    column: 1,
    at: Date.now() - 999999,
  })
  env.ext.activate(env.ctx)
  await new Promise((r) => setTimeout(r, 20))

  assert.equal(env.state.get('zjOpener.pending'), undefined)
  assert.equal(env.calls.find((c) => c[0] === 'openTextDocument'), undefined)
})
