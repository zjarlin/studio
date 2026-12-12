// 门禁回归测试：每条规则给最小夹具，坏法必须被抓到、合规夹具必须不误报。
// 用 node:test，不依赖具体应用；随 studio 一起发布。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import {
  checkControllerPeerBackendImports,
  checkHostPluginImplementations,
  checkPluginBackendImports,
  checkHostTokenOwnership,
  checkVueInjection,
  checkVueTypes,
  checkVueTransport,
  checkPackageServiceContract,
  checkTransportInjection
} from '../rules.mjs'
import { splitByBaseline, validateExceptions } from '../baseline.mjs'

// 夹具仓库在 /tmp 下，不会装依赖；直接把本仓解析到的编译器注入进去，
// 这样测试只验证规则本身，不验证「临时目录有没有 node_modules」。
// studio 自己不声明 typescript 依赖，编译器从宿主取（bun workspaces hoisted 后在仓库根，与 vue-tsc 同一份）。
const ts = createRequire(new URL('../../../../ui/package.json', import.meta.url))('typescript')

const roots = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'frontend-arch-'))
  roots.push(root)
  return root
}
function write(root, rel, content) {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
function cleanup() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}

const manifest = (name, exports) => JSON.stringify({ name, version: '0.0.0', exports })

test('Controller 不得直接导入另一个 biz 功能包的 backend', () => {
  const root = fixture()
  try {
    const device = 'studio/packages/biz/group/device'
    const driver = 'studio/packages/biz/group/driver'
    write(root, `${device}/package.json`, manifest('@example/device', { './shared': './shared/index.ts' }))
    write(root, `${driver}/package.json`, manifest('@example/driver', { './shared': './shared/index.ts' }))
    write(root, `${driver}/shared/index.ts`, 'export interface DriverPort {}')
    write(root, `${driver}/backend/value.ts`, 'export const peerValue = 1')
    write(root, `${device}/backend/controller/a.ts`, "import { peerValue } from '../../../driver/backend/value.ts'\n")
    const problems = checkControllerPeerBackendImports(root, { ts })
    assert.deepEqual(problems.map((it) => it.rule), ['controller-peer-backend-import'])
    assert.match(problems[0].message, /driver\/backend\/value\.ts/)
  } finally { cleanup() }
})

test('Controller 跨包 backend 规则同样覆盖 system 功能包', () => {
  const root = fixture()
  try {
    const source = 'studio/packages/system/audit'
    const target = 'studio/packages/system/tenant'
    write(root, `${source}/package.json`, manifest('@example/audit', { './shared': './shared/index.ts' }))
    write(root, `${target}/package.json`, manifest('@example/tenant', { './shared': './shared/index.ts' }))
    write(root, `${target}/backend/value.ts`, 'export const tenantValue = 1')
    write(root, `${source}/backend/controller/a.ts`, "import { tenantValue } from '../../../tenant/backend/value.ts'\n")
    const problems = checkControllerPeerBackendImports(root, { ts })
    assert.deepEqual(problems.map((it) => it.rule), ['controller-peer-backend-import'])
    assert.match(problems[0].message, /tenant\/backend\/value\.ts/)
  } finally { cleanup() }
})

test('插件和宿主前端按真实导入目标隔离业务后端半边', () => {
  const root = fixture()
  try {
    const feature = 'studio/packages/biz/group/example'
    const shared = '@example/feature/shared'
    const server = '@example/feature/service'
    const entry = 'ui/src/main.ts'
    write(root, `${feature}/package.json`, manifest('@example/feature', {
      './shared': './shared/index.ts', './service': './backend/service.ts', './di': './frontend/di.ts'
    }))
    write(root, `${feature}/backend/service.ts`, 'export class Service {}')
    write(root, `${feature}/shared/index.ts`, 'export interface Contract {}')
    write(root, `${feature}/frontend/di.ts`, 'export {}')
    write(root, 'ui/tsconfig.json', JSON.stringify({ compilerOptions: { paths: { '@source/*': [`../${feature}/*`] } } }))
    write(root, 'ui/src/host/registrations.ts', "import '@example/feature/di'")
    write(root, `${feature}/frontend/view.vue`, `<script setup lang="ts">
import type { Contract } from '${shared}'
// import '../backend/service.ts'
</script>
<template><p>import '../backend/service.ts'</p></template>`)
    write(root, entry, `import type { Contract } from '${shared}'`)
    assert.deepEqual(checkPluginBackendImports(root, { ts }), [])

    write(root, `${feature}/frontend/view.vue`, `<script setup lang="ts">
import type { Service } from '../backend/service.js'
</script>`)
    write(root, `${feature}/mobile/view.ts`, `const load = () => import('${server}')`)
    write(root, `${feature}/shared/index.ts`, "export * from '@source/backend/service'")
    write(root, entry, `import { Service } from '${server}'`)
    const findings = checkPluginBackendImports(root, { ts })
    assert.deepEqual(findings.map(({ file, line }) => `${file}:${line}`).sort(), [
      `${feature}/frontend/view.vue:2`, `${feature}/mobile/view.ts:1`, `${feature}/shared/index.ts:1`, `${entry}:1`
    ].sort())
    for (const finding of findings) {
      assert.equal(finding.rule, 'plugin-backend-import')
      assert.ok(finding.message.includes(`${feature}/backend/service.ts`))
    }
  } finally {
    cleanup()
  }
})

test('业务前端可取基础设施的共享契约和浏览器出口，直接取服务实现时报告实际文件', () => {
  const root = fixture()
  try {
    const feature = 'studio/packages/biz/example'
    const infra = 'studio/packages/common/infra-backend/tgm-ext'
    const caller = `${feature}/frontend/view.ts`
    write(root, `${feature}/package.json`, manifest('@example/ui', {}))
    write(root, `${infra}/package.json`, manifest('@zjarlin/tgm-ext', {
      '.': { browser: './frontend/index.ts', default: './backend/service.ts' },
      './shared': './backend/vocabulary.ts',
      './service': './backend/service.ts'
    }))
    write(root, `${infra}/frontend/index.ts`, 'export const browser = true')
    write(root, `${infra}/backend/vocabulary.ts`, "import type { Dialect } from './types.ts'; export type { Dialect }")
    write(root, `${infra}/backend/service.ts`, 'export function runJob() {}')
    write(root, caller, `import '@zjarlin/tgm-ext'
import type { Dialect } from '@zjarlin/tgm-ext/shared'
import { runJob } from '@zjarlin/tgm-ext/service'`)
    const [finding, ...other] = checkPluginBackendImports(root, { ts })
    assert.deepEqual(other, [])
    assert.equal(finding.file, caller)
    assert.equal(finding.line, 3)
    assert.ok(finding.message.includes(`${infra}/backend/service.ts`))

    write(root, `${infra}/backend/vocabulary.ts`, "export * from './service.ts'")
    assert.deepEqual(checkPluginBackendImports(root, { ts }).map(({ line }) => line), [2, 3])
  } finally {
    cleanup()
  }
})

test('后端宿主调用业务实现或按具体类取服务时报告实现位置，端口和生命周期注册可通过', () => {
  const root = fixture()
  try {
    const feature = 'studio/packages/system/example'
    write(root, `${feature}/package.json`, manifest('@example/feature', {
      './service': './backend/index.ts', './di': './backend/register.ts', './shared': './shared/index.ts'
    }))
    write(root, `${feature}/shared/index.ts`, 'export const port = Symbol(); export abstract class Contract { abstract read(): void }')
    write(root, `${feature}/backend/repository.ts`, 'export class DatabaseRepository { read() {} }')
    write(root, `${feature}/backend/index.ts`, `export { DatabaseRepository as Reader } from './repository.ts'
export abstract class LegacyPort { abstract read(): void }
export const portId = Symbol()
export interface Types { value: string }
export function runJob() {}`)
    write(root, `${feature}/backend/register.ts`, "import './repository.ts'")
    const caller = 'backend-ts/src/app/host/adapters/reader.ts'
    const registration = `import '@example/feature/di'
import { Contract, port } from '@example/feature/shared'
import { LegacyPort, portId, type Types } from '@example/feature/service'
declare const di: { get(token: unknown): unknown }
di.get(Contract)
di.get(port)
di.get(LegacyPort)
di.get(portId)
export type Info = Types`
    write(root, caller, registration)
    assert.deepEqual(checkHostPluginImplementations(root, { ts }), [])
    write(root, caller, registration + `
import { Reader as Service } from '@example/feature/service'
import * as feature from '@example/feature/service'
di.get(Service)
feature.runJob()`)
    const findings = checkHostPluginImplementations(root, { ts })
    assert.deepEqual(findings.map(({ file, symbol }) => [file, symbol]), [[caller, 'DatabaseRepository'], [caller, 'runJob']])
    assert.ok(findings[0].message.includes(`${feature}/backend/repository.ts`))
  } finally {
    cleanup()
  }
})

test('功能包拥有宿主 token，容器只拥有解析器 token', () => {
  const root = fixture()
  try {
    const dir = 'studio/packages/common/infra/cordis-ext'
    write(root, 'studio/packages/system/system-auth/shared/session.mjs', "export const HOST_AUTH = Symbol.for('host:auth')")
    write(root, `${dir}/resolver.ts`, "// 示例：getServiceOptional(HOST_AUTH)\nexport const key = Symbol.for('zjarlin.di.service-resolver')")
    assert.deepEqual(checkHostTokenOwnership(root, { ts }), [])

    for (const source of [
      "export const key = Symbol.for('host:auth')",
      "export const key = Symbol.for('zjarlin.http.client')",
      "export const HOST_FUTURE = Symbol()",
      "export interface HostFuturePort {}",
      "export * from '../ui-kit/shared/router.ts'",
      "export * from '@zjarlin/system-dict-ui/shared'",
      "export { HOST_AUTH } from './backend/ports.ts'",
      "export * from '@zjarlin/system-auth/shared'"
    ]) {
      write(root, `${dir}/ports.ts`, source)
      const [finding] = checkHostTokenOwnership(root, { ts })
      assert.equal(finding?.rule, 'host-token-ownership', source)
      assert.equal(finding.file, `${dir}/ports.ts`)
    }
  } finally {
    cleanup()
  }
})

test('R1.1 页面声明 interface 被抓到', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
interface DeviceVO {
  id: string
}
</script>
<template><div /></template>
`)
  const problems = checkVueTypes(root, { ts })
  assert.equal(problems.length, 1)
  assert.equal(problems[0].rule, 'vue-type-declaration')
  assert.equal(problems[0].symbol, 'DeviceVO')
  assert.match(problems[0].file, /demo\/index\.vue$/)
  cleanup()
})

test('R1.2 type / enum / class / declare module 都被抓到', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
type Row = { id: string }
enum Mode { A }
class Store {}
declare module 'x' { interface Y { a: string } }
</script>
`)
  const problems = checkVueTypes(root, { ts })
  const names = problems.map((p) => p.symbol).sort()
  // `declare module 'x'` 的名字是字符串字面量，报出来的是模块名 `x`。
  assert.deepEqual(names, ['Mode', 'Row', 'Store', 'x'])
  cleanup()
})

test('R1.3 函数体内的局部注解不报', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
import type { EntityRecord } from '../../../shared/index.ts'

const toRow = (row: EntityRecord): string => String(row.id)
</script>
`)
  assert.deepEqual(checkVueTypes(root, { ts }), [])
  cleanup()
})

test('R1.4 合规夹具不报', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeviceService, type DeviceVO } from '../../../shared/index.ts'

const service = useService(DeviceService)
const rows = ref<DeviceVO[]>([])
</script>
`)
  assert.deepEqual(checkVueTypes(root, { ts }), [])
  cleanup()
})

test('R1.5 注释里的 interface 不算声明', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
// interface FetchPayload { url: string }
/* type Row = { id: string } */
const x = 1
</script>
`)
  assert.deepEqual(checkVueTypes(root, { ts }), [])
  cleanup()
})

test('R2.1 import 传输层被抓到', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
import request from 'axios'
</script>
`)
  const problems = checkVueTransport(root, { ts })
  assert.equal(problems.length, 1)
  assert.equal(problems[0].rule, 'vue-transport-import')
  cleanup()
})

test('R2.2 直接调用 request / fetch 被抓到', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
const load = async () => {
  await request.get({ url: '/iot/device/page' })
  await fetch('/admin-api/x')
}
</script>
`)
  const rules = checkVueTransport(root, { ts }).map((p) => p.rule)
  assert.deepEqual(rules.sort(), ['vue-direct-request', 'vue-direct-request'])
  cleanup()
})

test('R2.3 注释里的示例不计入', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
// 不要写 import request from '@zjarlin/http'
// 也不要写 request.get(...) / fetch(url)
const x = 1
</script>
`)
  assert.deepEqual(checkVueTransport(root, { ts }), [])
  cleanup()
})

test('R2.4 负样本：合规页面改成直连后恰好一条红', () => {
  const root = fixture()
  const file = 'studio/packages/biz/demo/frontend/views/demo/index.vue'
  write(root, file, `<script setup lang="ts">
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeviceService } from '../../../shared/index.ts'
const service = useService(DeviceService)
</script>
`)
  assert.deepEqual(checkVueTransport(root, { ts }), [])
  write(root, file, `<script setup lang="ts">
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeviceService } from '../../../shared/index.ts'
const service = useService(DeviceService)
request.get({ url: '/iot/device/page' })
</script>
`)
  const problems = checkVueTransport(root, { ts })
  assert.equal(problems.length, 1)
  assert.equal(problems[0].rule, 'vue-direct-request')
  cleanup()
})

test('R3.1 有请求无 shared 契约', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', { '.': './pages.ts', './pages': './pages.ts' }))
  write(root, 'studio/packages/biz/demo/shared/api.ts', "import request from 'axios'\nexport const x = request\n")
  const rules = checkPackageServiceContract(root, { ts }).map((p) => p.rule)
  assert.ok(rules.includes('package-missing-shared'), rules.join(','))
  cleanup()
})

test('R3.2 有契约无 ./di 默认实现', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', { '.': './pages.ts', './shared': './shared/index.ts' }))
  write(root, 'studio/packages/biz/demo/shared/index.ts', 'export abstract class DemoService {}\n')
  write(root, 'studio/packages/biz/demo/frontend/views/demo/api.ts', "import request from 'axios'\n")
  const rules = checkPackageServiceContract(root, { ts }).map((p) => p.rule)
  assert.ok(rules.includes('package-missing-di'), rules.join(','))
  cleanup()
})

test('R3.3 提供传输门面的包不受约束', () => {
  const root = fixture()
  write(root, 'studio/packages/common/kit/package.json', manifest('@demo/kit', { './http': './frontend/http/index.ts' }))
  write(root, 'studio/packages/common/kit/frontend/http/index.ts', "import request from 'axios'\nexport default request\n")
  assert.deepEqual(checkPackageServiceContract(root, { ts }), [])
  cleanup()
})

test('R3.4 契约 + ./di 都齐时通过', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', {
    '.': './pages.ts',
    './shared': './shared/index.ts',
    './di': './shared/api.ts'
  }))
  write(root, 'studio/packages/biz/demo/shared/index.ts', 'export abstract class DemoService {}\n')
  write(root, 'studio/packages/biz/demo/shared/api.ts', "import request from 'axios'\nexport const x = request\n")
  assert.deepEqual(checkPackageServiceContract(root, { ts }), [])
  cleanup()
})

test('R3.5 测试文件里的拒绝样本不算「这个包在用传输层」', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', { '.': './pages.ts' }))
  // 校验器测试会故意写出被拒绝的说明符；它断言的是「拦得住」，不是「在用 axios」。
  write(root, 'studio/packages/biz/demo/validators/source-package.test.mjs',
    "const rejected = ['axios', 'https://example.com/a.js', '@/config']\nexport default rejected\n")
  write(root, 'studio/packages/biz/demo/validators/source-package.mjs',
    "export const validate = (list) => list.filter((item) => item === 'axios')\n")
  assert.deepEqual(checkPackageServiceContract(root, { ts }), [])
  cleanup()
})

test('R3.6 非测试文件 import 传输层仍然要求契约', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', { '.': './pages.ts' }))
  write(root, 'studio/packages/biz/demo/backend/client.ts', "import axios from 'axios'\nexport default axios\n")
  const rules = checkPackageServiceContract(root, { ts }).map((p) => p.rule)
  assert.ok(rules.includes('package-missing-shared'), rules.join(','))
  assert.ok(rules.includes('package-missing-di'), rules.join(','))
  cleanup()
})

test('R4.1 例外缺 reason / plan 视为台账损坏', () => {
  const problems = validateExceptions([{ rule: 'vue-type-declaration', file: 'a.vue' }])
  assert.equal(problems.length, 2)
  assert.ok(problems.some((p) => p.includes('reason')))
  assert.ok(problems.some((p) => p.includes('plan')))
})

test('R4.2 例外命中即豁免，未命中即失效', () => {
  const items = [{ rule: 'vue-type-declaration', file: 'a.vue', symbol: 'A' }]
  const exceptions = [{ rule: 'vue-type-declaration', file: 'a.vue', symbol: 'A', reason: 'x', plan: 'y' }]
  const { violations, stale } = splitByBaseline(items, exceptions)
  assert.equal(violations.length, 0)
  assert.equal(stale.length, 0)

  const gone = splitByBaseline([], exceptions)
  assert.equal(gone.violations.length, 0)
  assert.equal(gone.stale.length, 1)
})

test('R4.3 例外只按 file + rule 收窄，symbol 不同不误放行', () => {
  const items = [{ rule: 'vue-type-declaration', file: 'a.vue', symbol: 'B' }]
  const exceptions = [{ rule: 'vue-type-declaration', file: 'a.vue', symbol: 'A', reason: 'x', plan: 'y' }]
  const { violations, stale } = splitByBaseline(items, exceptions)
  assert.equal(violations.length, 1)
  assert.equal(stale.length, 1)
})

test('R5.1 包根不再有「第二个宿主」豁免：装配知识写进 packages/** 照样判红', () => {
  const root = fixture()
  // 2026-12-02 之前这条是**按文件名豁免**的（包根 `PreviewWrapper.vue` 跳过规则 A/B）。
  // 豁免删掉的判据：装配知识归宿主（`ui/src/quickstart/`、`ui/scripts/component-shots/`），
  // 而按文件名放行会把任何同名真页面一起放过去。
  write(root, 'studio/packages/biz/demo/PreviewWrapper.vue', `<script setup lang="ts">
import request from 'axios'
import { Single } from '@zjarlin/cordis-ext/frontend'
import { DemoService } from './shared/index.ts'

@Single(DemoService)
class PreviewDemoService implements DemoService {
  page = async () => ({ url: '/x', total: 0 })
}
request.get({ url: '/x' })
</script>
`)
  const types = checkVueTypes(root, { ts })
  const transport = checkVueTransport(root, { ts })
  // class 声明与 axios import、request.get 调用各报一条：不再有任何豁免。
  assert.equal(types.length, 1)
  assert.equal(transport.length, 2)
  cleanup()
})

test('R5.2 普通页面照常各报一条（豁免删除不影响本条的判据）', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/frontend/views/demo/index.vue', `<script setup lang="ts">
import request from 'axios'
interface DeviceVO { id: string }
</script>
`)
  const types = checkVueTypes(root, { ts })
  const transport = checkVueTransport(root, { ts })
  assert.equal(types.length, 1)
  assert.equal(transport.length, 1)
  cleanup()
})

test('R5.3 文件名的大小写与连字符变体都不再放行（豁免曾按名匹配，现整体删除）', () => {
  const root = fixture()
  // 以前 `preview-wrapper.vue` / `PreviewWrapper.vue` 两种拼法都豁免；删掉之后
  // 任何写法都必须判红。这条留着是为了防止有人「顺手恢复一个按文件名的例外」，
  // 恢复后本用例会先红。
  write(root, 'studio/packages/biz/demo/PreviewWrapper.vue', `<script setup lang="ts">
import request from 'axios'

request.get({ url: '/x' })
</script>
`)
  write(root, 'studio/packages/biz/demo/preview_wrapper.vue', `<script setup lang="ts">
import request from 'axios'

request.get({ url: '/x' })
</script>
`)
  assert.equal(checkVueTransport(root, { ts }).length, 4)
  cleanup()
})

test('R6.1 shared/api.ts import 请求门面（axios）被抓到', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', {
    '.': './pages.ts',
    './shared': './shared/index.ts',
    './di': './shared/api.ts'
  }))
  write(root, 'studio/packages/biz/demo/shared/index.ts', 'export abstract class DemoService {}\n')
  write(root, 'studio/packages/biz/demo/shared/api.ts', `import axios from 'axios'
import { DemoService } from './index.ts'

export class HttpDemoService extends DemoService {
  page = () => axios.get('/x')
}
`)
  const problems = checkTransportInjection(root, { ts })
  assert.equal(problems.length, 1)
  assert.equal(problems[0].rule, 'di-transport-import')
  assert.equal(problems[0].line, 1)
  cleanup()
})

test('R6.2 从容器注入 HOST_REQUEST_CLIENT 时不报', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', {
    '.': './pages.ts',
    './shared': './shared/index.ts',
    './di': './shared/api.ts'
  }))
  write(root, 'studio/packages/biz/demo/shared/index.ts', 'export abstract class DemoService {}\n')
  write(root, 'studio/packages/biz/demo/shared/api.ts', `import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import { DemoService } from './index.ts'

@Single(DemoService)
export class HttpDemoService extends DemoService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }
  page = () => this.request.get({ url: '/x' })
}
`)
  assert.deepEqual(checkTransportInjection(root, { ts }), [])
  cleanup()
})

test('R6.3 提供传输门面的包不受约束（它自己就是请求实现）', () => {
  const root = fixture()
  write(root, 'studio/packages/common/kit/package.json', manifest('@demo/kit', {
    './http': './frontend/http/index.ts',
    './di': './shared/api.ts'
  }))
  write(root, 'studio/packages/common/kit/shared/api.ts', "import request from 'axios'\nexport const x = request\n")
  assert.deepEqual(checkTransportInjection(root, { ts }), [])
  cleanup()
})

test('R6.4 backend/ 下仍有 di.ts 时报警（API 默认实现必须住 shared/）', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', {
    '.': './pages.ts',
    './shared': './shared/index.ts',
    './di': './shared/api.ts'
  }))
  write(root, 'studio/packages/biz/demo/shared/index.ts', 'export abstract class DemoService {}\n')
  write(root, 'studio/packages/biz/demo/shared/api.ts', 'export class HttpDemoService {}\n')
  // 即便内容只是转发，落点在 `backend/` 就算违规：这条判据看位置，不看内容。
  write(root, 'studio/packages/biz/demo/backend/di.ts', 'export * from "../../shared/api.ts"\n')
  const problems = checkTransportInjection(root, { ts })
  assert.deepEqual(problems.map((p) => p.rule), ['di-impl-in-backend'])
  assert.match(problems[0].message, /shared\/api\.ts/)
  cleanup()
})

test('Vue inject 的别名和命名空间也被拦截，容器装饰器不受影响', () => {
  const root = fixture()
  try {
    write(root, 'ui/src/A.vue', `<script setup>import { inject as read } from 'vue'; read(key)</script>`)
    write(root, 'ui/src/B.ts', `import * as runtime from '@vue/runtime-core'; runtime['inject'](key)`)
    write(root, 'ui/src/C.ts', `import { inject } from '@zjarlin/cordis-ext/frontend'`)
    assert.deepEqual(checkVueInjection(root, { ts }).map(it => it.file).sort(), ['ui/src/A.vue', 'ui/src/B.ts'])
  } finally { cleanup() }
})

// 域目录回归：组态与物联收进 `biz/scada/**`、`biz/iot/**` 之后，取清单如果还按固定深度，
// 读到的就是域目录本身（没有清单），20 个包一条规则都查不到，门禁却报「通过」。
test('R7.1 域目录下的包照样被规则 D/E 查到', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot/demo/package.json', manifest('@demo/ui', {
    '.': './pages.ts',
    './shared': './shared/index.ts',
    './di': './shared/api.ts'
  }))
  write(root, 'studio/packages/biz/iot/demo/shared/index.ts', 'export abstract class DemoService {}\n')
  write(root, 'studio/packages/biz/iot/demo/shared/api.ts', 'export class HttpDemoService {}\n')
  write(root, 'studio/packages/biz/iot/demo/backend/di.ts', 'export * from "../../shared/api.ts"\n')
  const problems = checkTransportInjection(root, { ts })
  assert.deepEqual(problems.map((p) => p.rule), ['di-impl-in-backend'])
  // 告警要指得出是哪个包：域目录必须留在包名里，否则 `biz/<name>` 少了中间那层。
  assert.equal(problems[0].package, 'biz/iot/demo')
  cleanup()
})

test('R7.2 域目录下的包照样被规则 C 查到', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot/demo/package.json', manifest('@demo/ui', { '.': './pages.ts' }))
  write(root, 'studio/packages/biz/iot/demo/frontend/views/demo/api.ts', "import request from 'axios'\n")
  const rules = checkPackageServiceContract(root, { ts }).map((p) => p.rule)
  assert.ok(rules.includes('package-missing-shared'), rules.join(','))
  cleanup()
})

test('R7.3 域目录里只有前端半边的半成品包也要进清单', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/iot/half/frontend/views/x/api.ts', "import request from 'axios'\n")
  const rules = checkPackageServiceContract(root, { ts }).map((p) => p.rule)
  assert.ok(rules.includes('package-missing-shared'), rules.join(','))
  cleanup()
})

test('R7.4 普通桶不受下钻影响，且 node_modules 不被当成包', () => {
  const root = fixture()
  write(root, 'studio/packages/biz/demo/package.json', manifest('@demo/ui', {
    '.': './pages.ts',
    './di': './shared/api.ts'
  }))
  write(root, 'studio/packages/biz/demo/shared/api.ts', 'export class HttpDemoService {}\n')
  write(root, 'studio/packages/biz/demo/node_modules/x/package.json', manifest('@x/ui', { './shared': './s.ts' }))
  write(root, 'studio/packages/biz/demo/frontend/views/a.ts', "import request from 'axios'\n")
  const problems = checkPackageServiceContract(root, { ts })
  assert.deepEqual(problems.map((p) => p.rule), ['package-missing-shared'])
  assert.equal(problems[0].package, 'biz/demo')
  cleanup()
})
