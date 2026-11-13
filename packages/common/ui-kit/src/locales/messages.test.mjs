import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { configureMessages, copyMessages, messages, t } from './index.ts'
import { flattenMessages } from './flatten.mjs'

afterEach(() => configureMessages())

test('业务词条显式注入且嵌套键可查，共享壳无需引入业务包', () => {
  configureMessages(flattenMessages({ action: { save: '保存示例' } }, 'example'))
  assert.equal(t('example.action.save'), '保存示例')
  assert.equal(t('account.login'), '登录')
  assert.equal(t('missing.key'), 'missing.key')
})

test('重复装配替换旧业务词条但保留对象身份和壳词条', () => {
  const original = messages
  configureMessages({ 'old.key': '旧值', 'account.login': '覆盖值' })
  configureMessages({ 'new.key': '新值' })
  assert.equal(messages, original)
  assert.equal(t('old.key'), 'old.key')
  assert.equal(t('new.key'), '新值')
  assert.equal(t('account.login'), '登录')
})

test('vue-i18n 修改副本不会破坏壳的扁平键查找', () => {
  configureMessages({ 'example.key': '原文案' })
  const snapshot = copyMessages()
  delete snapshot['example.key']
  snapshot.example = { key: '重写' }
  assert.equal(t('example.key'), '原文案')
})
