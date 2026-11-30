import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import {
  HOST_BUILD_CONFIG_KEYS,
  HOST_AUTH_IMPLEMENTATION,
  privateContextAccesses,
  storageContextAccesses,
  privateContextImportBlocked,
  buildEnvironmentTransform
} from './private-context.mjs'
import { requireFrom } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2])
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const dom = require('@vue/compiler-dom')
const inspect = (source, file = 'input.ts') => privateContextAccesses(source, file, ts, vue, dom)
const inspectStorage = (source, file = 'input.ts') => storageContextAccesses(source, file, ts, vue, dom)

const clean = [
  `const forbidden = ['getAccessToken', 'localStorage']; // sessionStorage\nconst pattern = /getRefreshToken/`,
  `interface Port { getAccessToken: () => string; localStorage: string }; type Token = typeof localStorage`,
  `const options = { localStorage: false, getAccessToken: () => undefined }; class Port { sessionStorage = false }`,
  `import type { getAccessToken } from './auth'; import { getRefreshToken } from './unused';`,
  `<script setup lang="ts">const label = 'localStorage'</script><template><p>getAccessToken sessionStorage</p></template>`,
  `import { getVisitTenantId, setVisitTenantId, getTenantId, hasSession, sessionRevision } from '@ui-kit/host'\ngetVisitTenantId()\nsetVisitTenantId('tenant-2')\ngetTenantId()\nhasSession()\nsessionRevision.value`
]
for (const source of clean) {
  assert.deepEqual(inspect(source, source.startsWith('<') ? 'input.vue' : 'input.ts'), [])
}

const privateReads = [
  'getAccessToken()',
  'port.getRefreshToken?.()',
  `import { getAccessToken as token } from './auth'; token()`
]
const storageReads = [
  'localStorage.getItem("key")',
  'window.sessionStorage.getItem("key")',
  'globalThis["localStorage"].clear()',
  `<script setup>const x = 1</script><template><p>{{ localStorage.getItem('x') }}</p></template>`
]
for (const source of privateReads) {
  assert(inspect(source).length > 0, source)
}
for (const source of storageReads) {
  assert.equal(inspect(source, source.startsWith('<') ? 'input.vue' : 'input.ts').length, 0, source)
  assert(inspectStorage(source, source.startsWith('<') ? 'input.vue' : 'input.ts').length > 0, source)
}

const trustedHostAuth = fs.readFileSync(path.join(root, HOST_AUTH_IMPLEMENTATION), 'utf8')
assert.deepEqual(inspect(trustedHostAuth, HOST_AUTH_IMPLEMENTATION), [])
const tenantSelect = fs.readFileSync(path.join(root, 'studio/packages/system/system-tenant/frontend/components/TenantSelect.vue'), 'utf8')
assert.deepEqual(inspect(tenantSelect, 'studio/packages/system/system-tenant/frontend/components/TenantSelect.vue'), [])

const hostAuthTarget = HOST_AUTH_IMPLEMENTATION
assert.equal(privateContextImportBlocked([{ target: 'studio/packages/system/system-auth/frontend/session.ts', names: ['getSessionState'] }]), true)
const sessionAuthTarget = 'studio/packages/system/system-auth/frontend/session.ts'
assert.equal(privateContextImportBlocked([{ target: hostAuthTarget, typeOnly: false, names: ['getVisitTenantId', 'setVisitTenantId'] }]), false)
assert.equal(privateContextImportBlocked([{ target: hostAuthTarget, typeOnly: true, names: ['HostAuthPort'] }]), false)
assert.equal(privateContextImportBlocked([{ target: hostAuthTarget, typeOnly: false, names: ['getAccessToken'] }]), true)
assert.equal(privateContextImportBlocked([{ target: hostAuthTarget, typeOnly: false, names: ['*'] }]), true)
assert.equal(privateContextImportBlocked([{ target: sessionAuthTarget, typeOnly: false, names: ['getVisitTenantId'] }]), true)

const environment = (source, file = 'input.ts') => buildEnvironmentTransform(source, file, ts, vue, dom)
const apply = (source, plan) => plan.edits
  .slice()
  .sort((left, right) => right.start - left.start || right.end - left.end)
  .reduce((value, edit) => value.slice(0, edit.start) + edit.text + value.slice(edit.end), source)

assert.deepEqual(environment('/* readBuildConfiguration(import.meta.env) */ const text="import.meta.env"').accesses, [])
assert.deepEqual(environment('type Env = typeof import.meta.env').accesses, [])

const direct = environment('const id = import.meta.env.VITE_APP_ID')
assert.equal(direct.accesses.length, 1)
assert.deepEqual(direct.keys, ['VITE_APP_ID'])
assert.deepEqual(direct.blockers, [])
assert.equal(apply('const id = import.meta.env.VITE_APP_ID', direct), 'const id = globalThis.scada.buildConfig.VITE_APP_ID')

const subscript = environment('const id = import.meta["env"]["VITE_APP_ID"]')
assert.deepEqual(subscript.keys, ['VITE_APP_ID'])
assert.equal(apply('const id = import.meta["env"]["VITE_APP_ID"]', subscript), 'const id = globalThis.scada.buildConfig["VITE_APP_ID"]')

const optional = environment('const base = import.meta.env?.VITE_BASE_PATH')
assert.deepEqual(optional.keys, ['VITE_BASE_PATH'])
assert.equal(apply('const base = import.meta.env?.VITE_BASE_PATH', optional), 'const base = globalThis.scada.buildConfig?.VITE_BASE_PATH')

const baseUrl = environment('createWebHashHistory(import.meta.env.BASE_URL)')
assert.deepEqual(baseUrl.keys, ['VITE_BASE_PATH'])
assert.equal(baseUrl.accesses[0].kind, 'compatibility')
assert.equal(apply('createWebHashHistory(import.meta.env.BASE_URL)', baseUrl), 'createWebHashHistory(globalThis.scada.buildConfig.VITE_BASE_PATH)')

const dev = environment('if (import.meta.env.DEV) warn()')
assert.deepEqual(dev.keys, [])
assert.deepEqual(dev.blockers, [])
assert.equal(apply('if (import.meta.env.DEV) warn()', dev), 'if (false) warn()')

const readerSource = `import { readBuildConfiguration as read } from '@zjarlin/config-center'\nread(import.meta.env)`
const reader = environment(readerSource)
assert.deepEqual(reader.keys, [...HOST_BUILD_CONFIG_KEYS].sort())
assert.deepEqual(reader.blockers, [])
assert.equal(apply(readerSource, reader), `import { readBuildConfiguration as read } from '@zjarlin/config-center'\nread(globalThis.scada.buildConfig)`)

const namespaceSource = `import * as configCenter from '@zjarlin/config-center'\nconfigCenter.readBuildConfiguration(import.meta.env)`
const namespaceReader = environment(namespaceSource)
assert.deepEqual(namespaceReader.keys, [...HOST_BUILD_CONFIG_KEYS].sort())
assert.equal(apply(namespaceSource, namespaceReader), `import * as configCenter from '@zjarlin/config-center'\nconfigCenter.readBuildConfiguration(globalThis.scada.buildConfig)`)

const unrelatedReader = environment(`import { readBuildConfiguration } from './other'\nreadBuildConfiguration(import.meta.env)`)
assert.deepEqual(unrelatedReader.edits, [])
assert.deepEqual(unrelatedReader.blockers, ['host-build-env-required:whole-environment'])
assert.deepEqual(environment('consume(import.meta.env)').blockers, ['host-build-env-required:whole-environment'])
assert.deepEqual(environment('const secret = import.meta.env.VITE_ACCESS_TOKEN').blockers, ['host-build-env-required:unknown-key'])
assert.deepEqual(environment('const key = "VITE_APP_ID"; const value = import.meta.env[key]').blockers, ['host-build-env-required:dynamic-key'])
assert.deepEqual(environment('const value = import.meta.env?.VITE_BASE_URL').blockers, ['host-build-env-required:unknown-key'])

const vueSource = `<script setup lang="ts">\nconst base = import.meta.env.VITE_BASE_PATH\n</script><template><p>{{ base }}</p></template>`
const vuePlan = environment(vueSource, 'input.vue')
assert.equal(vuePlan.accesses[0].start, vueSource.indexOf('import.meta.env'))
assert.equal(apply(vueSource, vuePlan), `<script setup lang="ts">\nconst base = globalThis.scada.buildConfig.VITE_BASE_PATH\n</script><template><p>{{ base }}</p></template>`)
const templated = environment(`<script setup lang="ts"></script><template><p>{{ import.meta.env.VITE_APP_ID }}</p></template>`, 'input.vue')
assert.deepEqual(templated.blockers, ['host-build-env-required:template-expression'])
assert.deepEqual(templated.edits, [])

const deterministic = environment(`const a=import.meta.env.VITE_APP_TITLE\nconst b=import.meta.env.VITE_APP_ID\nconst c=import.meta.env.VITE_BASE_PATH`)
assert.deepEqual(deterministic.keys, ['VITE_APP_ID', 'VITE_APP_TITLE', 'VITE_BASE_PATH'])
assert.deepEqual(deterministic.edits.map((edit) => edit.start), [...deterministic.edits.map((edit) => edit.start)].sort((a, b) => a - b))

console.log(JSON.stringify({
  positiveTokenReads: privateReads.length,
  storageFacadeReads: storageReads.length,
  falsePositiveNegatives: clean.length + 4,
  importGateChecks: 5,
  environmentChecks: 22,
  hostBuildKeys: HOST_BUILD_CONFIG_KEYS,
  passed: true
}))
