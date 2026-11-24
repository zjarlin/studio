import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { configureMessages, copyMessages, messages, mergeMessages, t } from '../frontend/messages/index.ts'
import { messages as shellMessages } from '../frontend/messages/zh-CN.ts'
import { messages as pageMessages } from '../frontend/messages/page.ts'
import { messages as accountMessages } from '../frontend/messages/account.ts'
import { flattenMessages } from '../frontend/flatten.mjs'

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
  snapshot.example = { key: '重写' } as unknown as string
  assert.equal(t('example.key'), '原文案')
})

test('三张内置词条表键集互不重叠', () => {
  // 重叠会让「谁盖住谁」取决于拼装顺序，且症状是一个页面里两种文案风格。
  const overlap = (left: Record<string, string>, right: Record<string, string>): string[] =>
    Object.keys(left).filter((key) => key in right)
  assert.deepEqual(overlap(pageMessages, shellMessages), [])
  assert.deepEqual(overlap(pageMessages, accountMessages), [])
  assert.deepEqual(overlap(shellMessages, accountMessages), [])
})

test('mergeMessages 只追加、不删除已有键', () => {
  const before = Object.keys(messages).length
  mergeMessages({ 'feature.extra': '附加' })
  assert.equal(t('feature.extra'), '附加')
  assert.equal(t('account.login'), '登录')
  assert.equal(Object.keys(messages).length, before + 1)
})
