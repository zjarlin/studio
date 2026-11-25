// 跨包契约：浏览器侧（frontend/browser.ts）生成的链接，扩展侧（uri-args.js）必须原样解析回来。
// 两边各自有测试还不够——参数名、编码方式一改就会静默对不上，这条把它们钉在一起。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { editorLinkUrl } from '../../frontend/browser.ts'

const require = createRequire(import.meta.url)
const { parseQuery, folderSpec } = require('../uri-args.js')

const BASE = 'vscode://zjarlin.zj-opener/open'

test('本地工程路径：浏览器生成的链接，扩展能还原出 root/file/line/column', () => {
  const link = { base: BASE, root: '/Users/me/proj' }
  const url = editorLinkUrl(link, { file: 'ui/src/App.vue', line: 12, column: 3 })
  const parsed = new URL(url)
  assert.equal(parsed.host, 'zjarlin.zj-opener')
  assert.equal(parsed.pathname, '/open')

  const args = parseQuery(parsed.search.slice(1))
  assert.equal(args.root, '/Users/me/proj')
  assert.equal(args.file, 'ui/src/App.vue')
  assert.equal(args.line, 12)
  assert.equal(args.column, 3)
  assert.equal(args.remote, '')
  assert.deepEqual(folderSpec(args.root, args.remote), { scheme: 'file', path: '/Users/me/proj' })
})

test('远程工程路径（含中文目录）：remote 与 root 都完整过河', () => {
  const link = {
    base: BASE,
    root: '/opt/cloud-dev/zjarlin/aio/workspace/公司的项目/water-treatment',
    remote: 'okm182',
  }
  const url = editorLinkUrl(link, { file: 'ui/src/甲.vue', line: 7, column: 2 })
  const args = parseQuery(new URL(url).search.slice(1))

  assert.equal(args.remote, 'okm182')
  assert.equal(args.root, '/opt/cloud-dev/zjarlin/aio/workspace/公司的项目/water-treatment')
  assert.equal(args.file, 'ui/src/甲.vue')
  assert.deepEqual(folderSpec(args.root, args.remote), {
    scheme: 'vscode-remote',
    authority: 'ssh-remote+okm182',
    path: '/opt/cloud-dev/zjarlin/aio/workspace/公司的项目/water-treatment',
  })
})

test('Windows 盘符路径：浏览器不破坏、扩展按 file scheme 还原', () => {
  const link = { base: BASE, root: 'C:/work/proj' }
  const url = editorLinkUrl(link, { file: 'ui/src/A.vue', line: 1, column: 1 })
  const args = parseQuery(new URL(url).search.slice(1))
  assert.equal(args.root, 'C:/work/proj')
  assert.deepEqual(folderSpec(args.root, args.remote), { scheme: 'file', path: 'C:/work/proj' })
})
