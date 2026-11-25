import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createBrowserHtmlStorageHost,
  htmlStorageNamespace,
  type HtmlStorageScope
} from '../frontend/core/html-storage.ts'

class FakeStorage {
  readonly values = new Map<string, string>()
  get length() { return this.values.size }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { this.values.set(key, value) }
  removeItem(key: string) { this.values.delete(key) }
  clear() { this.values.clear() }
}

test('Storage 命名空间按租户、文档和图元稳定隔离', () => {
  const local = new FakeStorage()
  const session = new FakeStorage()
  const host = createBrowserHtmlStorageHost({ localStorage: local, sessionStorage: session })
  const one: HtmlStorageScope = { tenantId: 'tenant-1', documentKey: 'view-1', symbolId: 'node-1' }
  const otherTenant = { ...one, tenantId: 'tenant-2' }
  const otherDocument = { ...one, documentKey: 'view-2' }
  const otherNode = { ...one, symbolId: 'node-2' }

  host.set('local', one, 'draft', 'A')
  host.set('session', one, 'filter', 'B')
  host.set('local', otherTenant, 'draft', 'C')
  host.set('local', otherDocument, 'draft', 'D')
  host.set('local', otherNode, 'draft', 'E')

  assert.deepEqual(host.snapshot(one), { local: { draft: 'A' }, session: { filter: 'B' } })
  assert.deepEqual(host.snapshot(otherTenant).local, { draft: 'C' })
  assert.deepEqual(host.snapshot(otherDocument).local, { draft: 'D' })
  assert.deepEqual(host.snapshot(otherNode).local, { draft: 'E' })
  assert.notEqual(htmlStorageNamespace(one), htmlStorageNamespace(otherTenant))
})

test('删除与清空只影响当前宿主范围，未知前缀保持不变', () => {
  const local = new FakeStorage()
  local.setItem('foreign:key', 'keep')
  const host = createBrowserHtmlStorageHost({ localStorage: local, sessionStorage: new FakeStorage() })
  const one: HtmlStorageScope = { tenantId: '1', documentKey: 'drawing', symbolId: 'chart' }
  const two = { ...one, symbolId: 'gauge' }
  host.set('local', one, 'a', '1')
  host.set('local', one, 'b', '2')
  host.set('local', two, 'a', '3')
  host.remove('local', one, 'a')
  assert.deepEqual(host.snapshot(one).local, { b: '2' })
  host.clear('local', one)
  assert.deepEqual(host.snapshot(one).local, {})
  assert.deepEqual(host.snapshot(two).local, { a: '3' })
  assert.equal(local.getItem('foreign:key'), 'keep')
})

test('浏览器 quota 错误原样交给桥，不用静默内存替代', async () => {
  const local = new FakeStorage()
  local.setItem = () => { throw new DOMException('quota exceeded', 'QuotaExceededError') }
  const host = createBrowserHtmlStorageHost({ localStorage: local, sessionStorage: new FakeStorage() })
  const scope: HtmlStorageScope = { tenantId: '1', documentKey: 'drawing', symbolId: 'chart' }
  assert.throws(() => host.set('local', scope, 'key', 'value'), /quota exceeded/)
})
