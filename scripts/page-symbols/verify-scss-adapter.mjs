import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { preprocessSourceStyles } from './scss-adapter.mjs'
import { requireFrom } from '../lib/packages.mjs'
const root = path.resolve(process.argv[2])
const require = requireFrom(root)
const sass = require('sass'), vue = require('@vue/compiler-sfc')
const convert = content => preprocessSourceStyles({ entry: 'Main.vue', files: [{ path: 'Main.vue', content }] }, { sass, vue })
for (const file of ['studio/packages/biz/demo-screen/frontend/views/demo/screen/DemoScreen.vue', 'studio/packages/common/ui-kit/frontend/components/descriptions/src/Descriptions.vue']) {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const result = convert(source)
  const before = vue.parse(source).descriptor, after = vue.parse(result.sourcePackage.files[0].content).descriptor
  assert.equal(before.template.content, after.template.content)
  assert.equal(before.scriptSetup.content, after.scriptSetup.content)
  assert.equal(after.styles[0].scoped, true)
  assert.equal(after.styles[0].lang, undefined)
  const css = result.transformations[0].generated.source
  assert(css.includes(file.includes('DemoScreen') ? '.demo-screen__header' : '.ui-descriptions-header__title::after'))
  assert.equal(result.transformations[0].original.source, before.styles[0].content)
}
assert.throws(() => convert('<template><div/></template><style lang="scss">@use "./missing";</style>'), /外部依赖/)
assert.throws(() => convert('<template><div/></template><style lang="scss">@import url("https://example.invalid/a.css");</style>'), /资源引用/)
assert.throws(() => convert('<template><div/></template><style lang="scss">.x{color:$missing}</style>'), /Undefined variable/)
assert.equal(convert('<template><div/></template><style scoped>.x{color:red}</style>').transformations.length, 0)
console.log(JSON.stringify({ checks: 6, passed: true, compiler: sass.info }))
const resource = '.box { &__image { background: url("data:image/png;base64,iVBORw0KGgo="); } }'
const external = preprocessSourceStyles({ entry: 'Main.vue', files: [{ path: 'Main.vue', content: '<template><div/></template><style lang="scss" scoped src="./external.scss"></style>' }, { path: 'external.scss', content: resource }] }, { sass, vue })
assert.equal(external.sourcePackage.files.length, 1)
const externalStyle = vue.parse(external.sourcePackage.files[0].content).descriptor.styles[0]
assert.equal(externalStyle.src, undefined)
assert.equal(externalStyle.scoped, true)
assert(externalStyle.content.includes('.box__image'))
assert(externalStyle.content.includes('data:image/png;base64,iVBORw0KGgo='))
assert.equal(external.transformations[0].original.source, resource)
assert.throws(() => convert('<template><div/></template><style lang="scss" src="./missing.scss"></style>'), /缺失/)
console.log(JSON.stringify({ externalStyleChecks: 2, passed: true }))
