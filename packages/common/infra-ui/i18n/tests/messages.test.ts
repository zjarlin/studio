import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { configureMessages, copyMessages, messages, mergeMessages, t } from '../frontend/messages/index.ts'
import { messages as shellMessages } from '../frontend/messages/zh-CN.ts'
import { messages as pageMessages } from '../frontend/messages/page.ts'
import { messages as accountMessages } from '../frontend/messages/account.ts'
import { flattenMessages } from '../frontend/flatten.mjs'
import { createStaticI18nPort, createVueI18n } from '../frontend/vue.ts'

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

test('组件通用词条必须能被模块级 t() 查到，而不只是宿主端口', () => {
  // 曾经的线上症状：确认弹窗标题是 `common.confirmTitle`、按钮是 `common.ok` / `common.cancel`，
  // 同一张页面里的正文却是中文。原因是组件表 `page.ts` 只叠在 `HOST_I18N` 端口的
  // `translate()` 上，没并进模块级 `t()` 的词表 —— 而 `@ui-kit/host` 的
  // `message.confirm()` 正好走 `t()`。两条路径查两张表，谁缺表只看调用方 import 了哪一个。
  configureMessages()
  for (const key of Object.keys(pageMessages)) {
    assert.equal(t(key), pageMessages[key], `模块级 t() 查不到组件词条 ${key}`)
  }
  // 反向也要成立：端口与模块级查表必须给同一个答案（同一个键不可能两种译文）。
  const staticPort = createStaticI18nPort()
  const { port: vuePort } = createVueI18n()
  for (const key of [...Object.keys(pageMessages), ...Object.keys(shellMessages)]) {
    assert.equal(staticPort.translate(key), t(key), `静态端口与 t() 不一致：${key}`)
    assert.equal(vuePort.translate(key), t(key), `vue 端口与 t() 不一致：${key}`)
  }
})

test('内置词条不存在「既是叶子又是前缀」的键', () => {
  // `'settings.menuMode': '菜单形态'` 与 `'settings.menuMode.side': '侧栏树'` 同时存在时，
  // vue-i18n 的 `flatJson` 会打 `[intlify] Ignore object flatten`，并且 `te()` / `tm()` / `rt()`
  // 查子树直接失败 —— 症状是「设置抽屉里这一组是中文，别处用 tm() 拿到键名」。
  // 判据放在内置表上：业务包自己的表可能有同样问题，但那是各自包该守的。
  const builtin: Record<string, string> = { ...pageMessages, ...shellMessages, ...accountMessages }
  const keys = Object.keys(builtin)
  const offenders = keys.filter((key) => keys.some((other) => other !== key && other.startsWith(`${key}.`)))
  assert.deepEqual(offenders, [], `这些键既是叶子又是前缀：${offenders.join(', ')}`)
})

test('mergeMessages 只追加、不删除已有键', () => {
  const before = Object.keys(messages).length
  mergeMessages({ 'feature.extra': '附加' })
  assert.equal(t('feature.extra'), '附加')
  assert.equal(t('account.login'), '登录')
  assert.equal(Object.keys(messages).length, before + 1)
})
