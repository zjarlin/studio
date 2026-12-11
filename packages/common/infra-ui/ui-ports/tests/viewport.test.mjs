// 宿主视口端口（`HOST_VIEWPORT`）的两个契约：
//   1. 断点是 md 的补集（767.9），由 `createViewportMobile()` 一处实现；
//   2. 真实宿主必须**绑定**它 —— 否则 ui-kit 的 `Descriptions` 永远读到兜底 `false`，
//      症状是「手机上描述列表还是横向两列」，而类型检查与构建全绿。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { MOBILE_MAX_WIDTH, MOBILE_QUERY } from '../shared/viewport.ts'
import { createViewportMobile } from '../frontend/host/viewport.ts'

const uiPortsDir = fileURLToPath(new URL('..', import.meta.url))

const realWindow = globalThis.window

/** 一个最小的 `matchMedia` 替身：只实现这一个端口真正用到的东西。 */
function stubWindow(matches) {
  const listeners = new Set()
  const query = {
    matches,
    addEventListener: (type, listener) => {
      if (type === 'change') listeners.add(listener)
    },
    removeEventListener: (type, listener) => {
      if (type === 'change') listeners.delete(listener)
    },
  }
  globalThis.window = { matchMedia: () => query }
  return {
    /** 模拟跨越断点：`matchMedia` 的 `change` 只在那一刻触发一次。 */
    cross(next) {
      query.matches = next
      for (const listener of listeners) listener({ matches: next })
    },
    get listenerCount() {
      return listeners.size
    },
  }
}

afterEach(() => {
  globalThis.window = realWindow
})

test('断点是 md 的补集：lt-md: / max-md: 生成的正是这一条', () => {
  assert.equal(MOBILE_MAX_WIDTH, 767.9)
  assert.equal(MOBILE_QUERY, '(max-width: 767.9px)')
})

test('没有 window（SSR / 单测）时按桌面处理，且不抛', () => {
  globalThis.window = undefined
  const { mobile, dispose } = createViewportMobile()
  assert.equal(mobile.value, false)
  dispose()
})

test('首帧就是真实值，跨断点时 change 把 Ref 翻过来', () => {
  const win = stubWindow(true)
  const { mobile, dispose } = createViewportMobile()
  assert.equal(mobile.value, true, '首帧必须已经是真实视口，不能等 mounted 再赋值')

  win.cross(false)
  assert.equal(mobile.value, false)
  win.cross(true)
  assert.equal(mobile.value, true)

  dispose()
  assert.equal(win.listenerCount, 0, 'dispose 必须把 change 监听摘掉')
})

test('宿主插件存在、绑的是 HOST_VIEWPORT，且从包的 ./di 出口可达', () => {
  // 这条断言故意是**静态的**：插件文件带 `@Single` 装饰器，Node 的 TS 类型剥离跑不了它
  // （装饰器尚未进标准），而把它绕成「先拿 Babel 转一遍」会让这份用例比被测代码还难懂。
  // 真正要守的是三件事：插件在、绑的 token 对、宿主 import 包入口时能经 `@Single`
  // 求值登记（`./di` 必须把那个模块拉到求值链上）。
  const plugin = readFileSync(join(uiPortsDir, 'frontend/host/viewport-plugin.ts'), 'utf8')
  assert.match(plugin, /bindInstance\(\s*HOST_VIEWPORT\b/, '插件必须绑定 HOST_VIEWPORT')
  assert.match(plugin, /phase = 'provide'/, '必须是 provide 阶段：页面渲染前端口就该在')
  assert.match(plugin, /host:viewport\.media/, '媒体查询监听要挂在自己的 effect 上，随 Fiber 回收')

  const di = readFileSync(join(uiPortsDir, 'di.ts'), 'utf8')
  assert.match(di, /HostViewportCompiletimePlugin/, '包的 ./di 出口必须重新导出这个插件')
  const frontendDi = readFileSync(join(uiPortsDir, 'frontend/di.ts'), 'utf8')
  assert.match(frontendDi, /HostViewportCompiletimePlugin/, 'frontend/di.ts 必须把插件拉进求值链')
})
