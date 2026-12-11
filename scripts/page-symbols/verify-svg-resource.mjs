import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { inlineImageModule } from './binary-resource.mjs'
import { requireFrom } from '../lib/packages.mjs'
const root = path.resolve(process.argv[2])
const require = requireFrom(root)
const runtime = { dom: require('@vue/compiler-dom'), vue: require('@vue/compiler-sfc') }
for (const code of ['403', '404', '500']) {
  const file = `studio/packages/common/infra-ui/ui-data-view/frontend/assets/svgs/${code}.svg`
  const content = fs.readFileSync(path.join(root, file), 'utf8')
  const result = inlineImageModule(file, { content }, runtime)
  const exported = await import('data:text/javascript;base64,' + Buffer.from(result.content).toString('base64'))
  assert.equal(Buffer.from(exported.default.split(',')[1], 'base64').toString(), content)
}
for (const content of ['<svg><script>alert(1)</script></svg>', '<svg onload="alert(1)"/>', '<svg><path fill="url(https://bad.invalid/a)"/></svg>', '<svg><style>@import "https://bad.invalid/a";</style></svg>', '<!DOCTYPE svg><svg/>']) {
  assert.throws(() => inlineImageModule('bad.svg', { content }, runtime))
}
console.log(JSON.stringify({ checks: 8, passed: true }))
