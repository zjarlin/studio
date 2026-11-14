import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { privateContextAccesses, buildEnvironmentAccesses } from './private-context.mjs'
const require = createRequire(path.resolve(process.argv[2], 'ui/package.json'))
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const dom = require('@vue/compiler-dom')
const inspect = (source, file = 'input.ts') => privateContextAccesses(source, file, ts, vue, dom)
const clean = [
  `const forbidden = ['getAccessToken', 'localStorage']; // sessionStorage\nconst pattern = /getRefreshToken/`,
  `interface Port { getAccessToken: () => string; localStorage: string }; type Token = typeof localStorage`,
  `const options = { localStorage: false, getAccessToken: () => undefined }; class Port { sessionStorage = false }`,
  `import type { getAccessToken } from './auth'; import { getRefreshToken } from './unused';`,
  `<script setup lang="ts">const label = 'localStorage'</script><template><p>getAccessToken sessionStorage</p></template>`
]
for (const source of clean) { assert.deepEqual(inspect(source, source.startsWith('<') ? 'input.vue' : 'input.ts'), []) }
const privateReads = [
  'localStorage.getItem("key")',
  'window.sessionStorage.getItem("key")',
  'globalThis["localStorage"].clear()',
  'getAccessToken()',
  'port.getRefreshToken?.()',
  `import { getAccessToken as token } from './auth'; token()`,
  `<script setup>const x = 1</script><template><p>{{ localStorage.getItem('x') }}</p></template>`
]
for (const source of privateReads) { assert(inspect(source, source.startsWith('<') ? 'input.vue' : 'input.ts').length > 0, source) }
const environment = source => buildEnvironmentAccesses(source, 'input.ts', ts, vue, dom)
assert.deepEqual(environment('/* readBuildConfiguration(import.meta.env) */ const text="import.meta.env"'), [])
assert.deepEqual(environment('const env=import.meta.env'), ['import.meta.env'])
assert.deepEqual(environment('const env=import.meta["env"]'), ['import.meta["env"]'])
assert.deepEqual(environment('const env=import.meta.env?.VITE_BASE_URL'), ['import.meta.env'])
console.log(JSON.stringify({ positiveRuntimeReads: privateReads.length, falsePositiveNegatives: clean.length, environmentChecks: 4, passed: true }))
