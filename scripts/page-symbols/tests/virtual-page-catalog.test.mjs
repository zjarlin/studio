import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { inspectVirtualImports, virtualPageCatalogSource } from '../virtual-page-catalog.mjs'
const require = createRequire(new URL('../../../../ui/package.json', import.meta.url))
const ts = require('typescript')
const inspect = (source) => inspectVirtualImports(ts.createSourceFile('sample.ts', source, ts.ScriptTarget.Latest, true), ts)

test('静态快照逐字确定且全部只读，仅导出两个名字', async () => {
  assert.equal(virtualPageCatalogSource(), virtualPageCatalogSource())
  const value = await import(`data:text/javascript,${encodeURIComponent(virtualPageCatalogSource())}`)
  assert.deepEqual(Object.keys(value), ['catalog', 'metadata'])
  for (const item of [value.catalog, value.catalog.menus, value.catalog.packages, value.metadata]) { assert.ok(Object.isFrozen(item)) }
  assert.throws(() => value.catalog.menus.push({}), TypeError)
  assert.throws(() => { value.catalog.application = 'host' }, TypeError)
  assert.deepEqual(value.catalog, { schemaVersion: 1, application: '', packages: [], menus: [] })
  assert.deepEqual(value.metadata, {})
})
for (const source of [
  "import { catalog } from 'virtual:page-catalog'",
  "import { metadata } from 'virtual:page-catalog'",
  "import { catalog as c, metadata as m } from 'virtual:page-catalog'",
  "import type { catalog } from 'virtual:page-catalog'",
]) {
  test(`允许：${source}`, () => { const result = inspect(source); assert.deepEqual(result.blockers, []); assert.equal(result.imports.length, 1) })
}
for (const source of [
  "import { pages } from 'virtual:page-catalog'",
  "import { catalog, other } from 'virtual:page-catalog'",
  "import pages from 'virtual:page-catalog'",
  "import pages, { catalog } from 'virtual:page-catalog'",
  "import * as all from 'virtual:page-catalog'",
  "import 'virtual:page-catalog'",
  "import {} from 'virtual:page-catalog'",
  "import { catalog } from 'virtual:other'",
  "import('virtual:page-catalog')",
  'import(`virtual:page-catalog`)',
  'import(name)',
  "export { catalog } from 'virtual:page-catalog'",
  "export * from 'virtual:page-catalog'",
  "import value = require('virtual:page-catalog')",
  "require('virtual:page-catalog')",
  "type Value = import('virtual:page-catalog').catalog",
]) {
  test(`拒绝：${source}`, () => { const result = inspect(source); assert.ok(result.blockers.length > 0); assert.equal(result.imports.length, 0) })
}
test('字符串与注释不当成导入', () => { assert.deepEqual(inspect("// import('virtual:page-catalog')\nconst text = 'virtual:other'"), { imports: [], blockers: [] }) })
