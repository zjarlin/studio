import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inspectSourceRouteCapabilities, inspectSourceRouteSource } from '../route-capabilities.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const require = createRequire(path.join(root, 'ui/package.json'))
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')

function audit(source, filename = 'Page.vue') {
  return inspectSourceRouteSource(source, filename, { ts, vue })
}

test('useRoute 读取只放行 URL 快照字段', () => {
  const report = audit(`<script setup lang="ts">
import { useRoute } from 'vue-router'
const route = useRoute()
console.log(route.name, route.path, route.fullPath, route.hash, route.params, route.query)
console.log(route.meta)
</script>`)
  assert.equal(report.required, true)
  assert.deepEqual(report.supported, ['route.fullPath', 'route.hash', 'route.name', 'route.params', 'route.path', 'route.query', 'useRoute'])
  assert.deepEqual(report.unsupported, ['route.meta'])
  assert.deepEqual(report.blockers, ['host-route-capability-required:route.meta'])
})

test('useRouter 白名单成员、直接调用、别名和解构均按白名单识别', () => {
  const report = audit(`<script setup lang="ts">
import { useRouter } from 'vue-router'
const router = useRouter()
const alias = router
const { push: go, replace } = useRouter()
router.resolve('/a')
alias.hasRoute('a')
useRouter().currentRoute.value
router.options.linkActiveClass
router.isReady()
go('/b')
replace('/c')
</script>`)
  assert.equal(report.required, true)
  assert.deepEqual(report.supported, [
    'useRouter',
    'useRouter.currentRoute',
    'useRouter.hasRoute',
    'useRouter.isReady',
    'useRouter.options',
    'useRouter.push',
    'useRouter.replace',
    'useRouter.resolve'
  ])
  assert.deepEqual(report.unsupported, [])
})

test('RouterLink、路由守卫放行，RouterView 保持精确阻断', () => {
  const report = audit(`<script setup lang="ts">
import { RouterLink, RouterView, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
onBeforeRouteLeave(() => true)
onBeforeRouteUpdate(() => true)
</script>
<template><RouterLink to="/a">A</RouterLink><RouterView /></template>`)
  assert.deepEqual(report.supported, ['RouterLink', 'onBeforeRouteLeave', 'onBeforeRouteUpdate'])
  assert.deepEqual(report.unsupported, ['RouterView'])
  assert.deepEqual(report.blockers, ['host-route-capability-required:RouterView'])
})

test('自建路由、动态路由表与新增路由不能进入图元', () => {
  const report = audit(`<script setup lang="ts">
import { createRouter, createMemoryHistory, addRoute } from 'vue-router'
const router = createRouter({ history: createMemoryHistory(), routes: [] })
router.addRoute({ path: '/x' })
addRoute()
</script>`)
  assert.equal(report.required, true)
  assert.deepEqual(report.unsupported, ['addRoute', 'createMemoryHistory', 'createRouter', 'useRouter.addRoute'])
})

test('命名空间静态调用可用，动态访问和非门面 API 阻断', () => {
  const supported = audit(`<script setup lang="ts">
import * as routes from 'vue-router'
const router = routes.useRouter()
router.push('/safe')
routes.useRoute()
</script>`)
  assert.deepEqual(supported.unsupported, [])
  assert.ok(supported.supported.includes('useRouter'))
  assert.ok(supported.supported.includes('useRoute'))
  assert.ok(supported.supported.includes('useRouter.push'))

  const dynamic = audit(`<script setup lang="ts">
import * as routes from 'vue-router'
const name = 'beforeEach'
routes[name]
routes.RouterView
const api = routes
</script>`)
  assert.deepEqual(dynamic.unsupported, ['RouterView', 'vue-router-namespace', 'vue-router.*'])
})

test('全局 $route/$router 与 Vue 模板表达式都经过同一白名单', () => {
  const report = audit(`<script setup lang="ts">
import { getCurrentInstance } from 'vue'
const router = getCurrentInstance()?.appContext.config.globalProperties.$router
</script>
<template>
  <button @click="$router.push('/a')">{{ $route.query.tab }}</button>
  <p>{{ $route.meta.privateFixture }}</p>
</template>`)
  assert.ok(report.supported.includes('$router'))
  assert.ok(report.supported.includes('$route.query'))
  assert.ok(report.unsupported.includes('$route.meta'))
})

test('未知 Router 成员、动态成员与路由模板元数据明确阻断', () => {
  const report = audit(`<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
const route = useRoute()
const router = useRouter()
const member = 'beforeEach'
router[member]()
router.beforeEach(() => true)
</script>
<template><p>{{ route.meta.title }}</p></template>`)
  assert.deepEqual(report.unsupported, ['route.meta', 'useRouter.*', 'useRouter.beforeEach'])
  assert.deepEqual(report.blockers, [
    'host-route-capability-required:route.meta',
    'host-route-capability-required:useRouter.*',
    'host-route-capability-required:useRouter.beforeEach'
  ])
})

test('静态字符串和全部为白名单字面量的条件元素访问可用', () => {
  const supported = audit(`<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
const route = useRoute()
const router = useRouter()
router['push']('/a')
router[route.query.compact ? 'replace' : 'push']('/b')
router[(true ? ('isReady') : 'resolve')]('/c')
console.log(route['query'].tab)
</script>`)
  assert.deepEqual(supported.unsupported, [])
  assert.ok(supported.supported.includes('useRouter.push'))
  assert.ok(supported.supported.includes('useRouter.replace'))
  assert.ok(supported.supported.includes('useRouter.isReady'))
  assert.ok(supported.supported.includes('useRouter.resolve'))
  assert.ok(supported.supported.includes('route.query'))

  const dynamicBranch = audit(`<script setup lang="ts">
import { useRouter } from 'vue-router'
const router = useRouter()
const member = 'push'
router[member ? 'replace' : member]('/blocked')
</script>`)
  assert.deepEqual(dynamicBranch.unsupported, ['useRouter.*'])
})

test('无路由与纯类型导入不产生宿主路由要求', () => {
  const empty = audit(`<script setup lang="ts">const value = 1</script><template><p>{{ value }}</p></template>`)
  assert.deepEqual(empty, { required: false, supported: [], unsupported: [], blockers: [] })

  const typeOnly = audit(`<script setup lang="ts">import type { RouteLocationRaw, Router } from 'vue-router'
const value: RouteLocationRaw = '/a'
let router: Router | undefined
</script>`)
  assert.deepEqual(typeOnly, { required: false, supported: [], unsupported: [], blockers: [] })
})

test('完整源码包汇总多个文件的能力与阻断项', () => {
  const report = inspectSourceRouteCapabilities([
    { path: 'uses.ts', content: `import { useRouter } from 'vue-router'; useRouter().push('/a')` },
    { path: 'blocked.vue', content: `<script setup>import { RouterView } from 'vue-router'</script><template><RouterView /></template>` }
  ], { ts, vue })
  assert.equal(report.required, true)
  assert.deepEqual(report.supported, ['useRouter', 'useRouter.push'])
  assert.deepEqual(report.unsupported, ['RouterView'])
  assert.deepEqual(report.blockers, ['host-route-capability-required:RouterView'])
})
