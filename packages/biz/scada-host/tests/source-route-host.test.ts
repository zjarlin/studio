import assert from 'node:assert/strict'
import test from 'node:test'
import { createRenderer, defineComponent, nextTick } from 'vue'
import type { Router } from 'vue-router'
import { useSourceRouteHost } from '../frontend/host/source-route.ts'

function route(path: string, name: string | null = null, state: Record<string, unknown> = {}) {
  return {
    name,
    path,
    fullPath: path,
    hash: '',
    params: {},
    query: {},
    state,
    matched: [{}],
    meta: { privateFixture: true }
  }
}

function createRouterHarness() {
  let guard: ((to: ReturnType<typeof route>) => unknown) | undefined
  const currentRoute = { value: route('/') }
  let manual = false
  const queued: Array<{
    value: string | { path?: string; name?: string; state?: Record<string, unknown> }
    resolve: (value: unknown) => void
    reject: (cause: unknown) => void
  }> = []

  async function execute(value: string | { path?: string; name?: string; state?: Record<string, unknown> }) {
    const target = router.resolve(value)
    const allowed = guard ? await guard(target) : true
    if (allowed === false || allowed instanceof Error) return new Error(`Navigation aborted by guard: ${target.fullPath}`)
    currentRoute.value = target
    return undefined
  }

  const router = {
    currentRoute,
    beforeEach(callback: (to: ReturnType<typeof route>) => unknown) {
      guard = callback
      return () => { guard = undefined }
    },
    resolve(value: string | { path?: string; name?: string; state?: Record<string, unknown> }) {
      if (typeof value === 'string') return route(value)
      return route(value.path ?? '/', value.name ?? null, value.state)
    },
    async push(value: string | { path?: string; name?: string; state?: Record<string, unknown> }) {
      if (manual) return new Promise((resolve, reject) => queued.push({ value, resolve, reject }))
      return execute(value)
    },
    async replace(value: string | { path?: string; name?: string; state?: Record<string, unknown> }) {
      return this.push(value)
    },
    getRoutes() { return [route('/'), route('/next', 'Next')] }
  } as unknown as Router
  return {
    router,
    currentRoute,
    guardActive: () => Boolean(guard),
    pauseNavigation() { manual = true },
    async navigateExternally(path: string) {
      return execute(route(path, null, {}))
    },
    async resumeNavigation() {
      const next = queued.shift()
      assert.ok(next, 'expected a queued internal navigation')
      try {
        next.resolve(await execute(next.value))
      } catch (cause) {
        next.reject(cause)
      }
    }
  }
}

const renderer = createRenderer<{ id: number }, { id: number }>({
  patchProp() {},
  insert() {},
  remove() {},
  createElement: () => ({ id: 1 }),
  createText: () => ({ id: 2 }),
  createComment: () => ({ id: 3 }),
  setText() {},
  setElementText() {},
  parentNode: () => null,
  nextSibling: () => null
})

test('图元导航统一经过宿主预检，卸载时移除全局守卫', async () => {
  const harness = createRouterHarness()
  const confirmations: unknown[] = []
  let navigate: ReturnType<typeof useSourceRouteHost>
  const Root = defineComponent({
    setup() {
      navigate = useSourceRouteHost({
        confirm(to) {
          confirmations.push(to)
          return true
        }
      })
      return () => null
    }
  })
  const app = renderer.createApp(Root)
  app.config.globalProperties.$router = harness.router
  app.mount({ id: 0 })
  await nextTick()
  assert.equal(harness.guardActive(), true)

  const first = await navigate!({ method: 'push', to: { path: '/next' } }, new AbortController().signal)
  assert.equal(first.accepted, true)
  assert.deepEqual(confirmations, [{
    name: null,
    path: '/next',
    fullPath: '/next',
    hash: '',
    params: {},
    query: {}
  }])

  harness.currentRoute.value = route('/')
  const second = await navigate!({ method: 'push', to: { path: '/next' } }, new AbortController().signal)
  assert.equal(second.accepted, true)
  assert.equal(confirmations.length, 2)

  app.unmount()
  assert.equal(harness.guardActive(), false)
})

test('图元内部与外部导航都经过宿主统一预检，不存在可复用的确认旁路', async () => {
  const harness = createRouterHarness()
  const confirmations: unknown[] = []
  let navigate: ReturnType<typeof useSourceRouteHost>
  const Root = defineComponent({
    setup() {
      navigate = useSourceRouteHost({
        confirm(to) {
          confirmations.push(to)
          return true
        }
      })
      return () => null
    }
  })
  const app = renderer.createApp(Root)
  app.config.globalProperties.$router = harness.router
  app.mount({ id: 0 })
  await nextTick()

  harness.pauseNavigation()
  const internal = navigate!({ method: 'push', to: { path: '/next' } }, new AbortController().signal)
  await harness.navigateExternally('/next')
  assert.equal(confirmations.length, 1, 'external navigation must run the symbol guard')

  await harness.resumeNavigation()
  assert.equal((await internal).accepted, true)
  assert.equal(confirmations.length, 2, 'internal navigation must run the same host precheck')
  assert.equal(harness.currentRoute.value.path, '/next')

  app.unmount()
})


test('路由预检抛错时阻止宿主提交URL', async () => {
  const harness = createRouterHarness()
  let navigate: ReturnType<typeof useSourceRouteHost>
  const Root = defineComponent({
    setup() {
      navigate = useSourceRouteHost({
        confirm() {
          return Promise.reject(new Error('异步守卫失败'))
        }
      })
      return () => null
    }
  })
  const app = renderer.createApp(Root)
  app.config.globalProperties.$router = harness.router
  app.mount({ id: 0 })
  await nextTick()

  assert.match(String(await harness.navigateExternally('/next')), /aborted by guard/)
  assert.equal(harness.currentRoute.value.path, '/')
  const result = await navigate!({ method: 'push', to: { path: '/next' } }, new AbortController().signal)
  assert.equal(result.accepted, false)
  assert.equal(harness.currentRoute.value.path, '/')

  app.unmount()
})
