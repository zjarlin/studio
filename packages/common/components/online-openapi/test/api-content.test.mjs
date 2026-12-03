import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { validateApiContent } from '../frontend/api-content.mjs'

// scada 运行态的沙箱脚本是独立分发的 JS 资源（不能 import 本包），因此保留一份等价副本。
// 在本仓里就逐条比对两份实现；本包单独发布、没有该文件时自动跳过，不影响独立使用。
const SIBLING = fileURLToPath(
  new URL('../../../../biz/scada/scada-evaluator/assets.mjs', import.meta.url)
)
const skip = existsSync(SIBLING) ? false : '未找到 scada 运行态副本（本包独立使用）'
const scada = skip ? undefined : await import(SIBLING)
const validateInScadaRuntime = scada?.validateApiContent ?? (() => true)

// 接口内容的形状规则有三份使用者：浏览器保存前、JVM 保存校验、scada 运行态沙箱。
// 前两份共用 `api-content.mjs` / `OnlineOpenApiContent`；第三份是 scada 包自带的等价副本。
// 这里逐条比对「接受/拒绝 + 错误文案」，任一份漂移就失败，避免三套规则各说各话。
const CASES = [
  ['最小 GET', { method: 'GET', url: 'https://example.com/a' }],
  ['全部字段', {
    method: 'POST',
    url: 'https://example.com/a?x=1',
    headers: { 'Content-Type': 'application/json' },
    body: '{"a":1}',
    description: '说明'
  }],
  ['占位符 URL', { method: 'GET', url: 'https://example.com/{{id}}/detail?page={{page}}' }],
  ['缺 method', { url: 'https://example.com/a' }],
  ['不支持的方法', { method: 'TRACE', url: 'https://example.com/a' }],
  ['相对地址', { method: 'GET', url: '/admin-api/x' }],
  ['带凭据', { method: 'GET', url: 'https://u:p@example.com/a' }],
  ['带片段', { method: 'GET', url: 'https://example.com/a#x' }],
  ['非 HTTP 协议', { method: 'GET', url: 'ftp://example.com/a' }],
  ['多出字段', { method: 'GET', url: 'https://example.com/a', extra: 1 }],
  ['禁设请求头', { method: 'GET', url: 'https://example.com/a', headers: { Host: 'x' } }],
  ['头名不合法', { method: 'GET', url: 'https://example.com/a', headers: { 'bad name': 'x' } }],
  ['头值带换行', { method: 'GET', url: 'https://example.com/a', headers: { Accept: 'a\nb' } }],
  ['GET 带请求体', { method: 'GET', url: 'https://example.com/a', body: '{}' }],
  ['超长说明', { method: 'GET', url: 'https://example.com/a', description: 'x'.repeat(201) }],
  ['分类文件夹', { method: 'GET', url: 'https://example.com/a', folderId: 'f1' }],
  ['调用逻辑合法', {
    method: 'GET',
    url: 'https://example.com/a',
    logic: { language: 'ts', source: 'return { total: 1 }' }
  }],
  ['调用逻辑非对象', { method: 'GET', url: 'https://example.com/a', logic: 'return 1' }],
  ['调用逻辑语言不支持', {
    method: 'GET',
    url: 'https://example.com/a',
    logic: { language: 'js', source: 'return 1' }
  }],
  ['调用逻辑源码为空', {
    method: 'GET',
    url: 'https://example.com/a',
    logic: { language: 'ts', source: '   ' }
  }],
  ['调用逻辑超长', {
    method: 'GET',
    url: 'https://example.com/a',
    logic: { language: 'ts', source: 'x'.repeat(16385) }
  }],
  ['调用逻辑多字段', {
    method: 'GET',
    url: 'https://example.com/a',
    logic: { language: 'ts', source: 'return 1', url: 'https://evil.test' }
  }],
  ['内容非对象', 'not-an-object']
]

const outcome = (fn, content) => {
  try {
    fn(content)
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error.message }
  }
}

for (const [name, content] of CASES) {
  test(`与 scada 运行态同规则：${name}`, { skip }, () => {
    const ours = outcome(validateApiContent, content)
    const theirs = outcome(validateInScadaRuntime, content)
    assert.equal(ours.ok, theirs.ok, `${name}：接受与否不一致`)
    if (!ours.ok) assert.equal(ours.message, theirs.message, `${name}：错误文案不一致`)
  })
}
