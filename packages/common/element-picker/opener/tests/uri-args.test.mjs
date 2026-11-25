// 扩展侧的纯解析逻辑测试（不 require vscode，可在任何机器上跑）。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { parseQuery, folderSpec, childPath } = require('../uri-args.js')

test('解析完整查询串：中文字录 + remote', () => {
  const query =
    'root=%2Fopt%2F%E5%85%AC%E5%8F%B8%E7%9A%84%E9%A1%B9%E7%9B%AE%2Fwater-treatment' +
    '&file=ui%2Fsrc%2FA.vue&line=12&column=3&remote=okm182'
  assert.deepEqual(parseQuery(query), {
    root: '/opt/公司的项目/water-treatment',
    remote: 'okm182',
    file: 'ui/src/A.vue',
    line: 12,
    column: 3,
  })
})

test('缺 line/column 时退到 1，非法值也退到 1', () => {
  const parsed = parseQuery('root=%2Frepo&file=a.ts&line=abc&column=-2')
  assert.equal(parsed.line, 1)
  assert.equal(parsed.column, 1)
})

test('file 的反斜杠与 ./ 前缀被归一', () => {
  assert.equal(parseQuery('root=%2Frepo&file=.%2Fui%5Csrc%5CA.vue').file, 'ui/src/A.vue')
})

test('空查询串不抛错', () => {
  assert.deepEqual(parseQuery(''), {
    root: '',
    remote: '',
    file: '',
    line: 1,
    column: 1,
  })
})

test('本机绝对路径 → file scheme', () => {
  assert.deepEqual(folderSpec('/Users/me/proj', ''), { scheme: 'file', path: '/Users/me/proj' })
})

test('Windows 盘符路径 → file scheme（正斜杠归一，保留盘符）', () => {
  assert.deepEqual(folderSpec('C:\\Users\\me\\proj', ''), { scheme: 'file', path: 'C:/Users/me/proj' })
})

test('有 remote → vscode-remote + ssh-remote 授权', () => {
  assert.deepEqual(folderSpec('/opt/app', 'okm182'), {
    scheme: 'vscode-remote',
    authority: 'ssh-remote+okm182',
    path: '/opt/app',
  })
})

test('root 已是绝对 URI 时原样传递（两种情况都不再拼 remote）', () => {
  assert.deepEqual(folderSpec('file:///tmp/proj', ''), { scheme: 'raw', uri: 'file:///tmp/proj' })
  assert.deepEqual(folderSpec('vscode-remote://ssh-remote+okm182/opt/app', 'ignored'), {
    scheme: 'raw',
    uri: 'vscode-remote://ssh-remote+okm182/opt/app',
  })
})

test('空 root → null（调用方据此放弃）', () => {
  assert.equal(folderSpec('', ''), null)
})

test('拼接工程根下的文件，容忍根尾斜杠与文件首斜杠', () => {
  assert.equal(childPath('/opt/app/', '/ui/src/A.vue'), '/opt/app/ui/src/A.vue')
})

test('Windows 的 file URI 根路径（/c:/…）拼接正确', () => {
  assert.equal(childPath('/c:/Users/me/proj', 'ui/src/A.vue'), '/c:/Users/me/proj/ui/src/A.vue')
})
