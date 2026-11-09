import assert from 'node:assert/strict'
import test from 'node:test'
import { validateComponentPath, validateComponentPaths } from './component-allowlist.mjs'

// 平台页面前缀由宿主注入；测试用中性目录代替真实业务页面。
const platformPrefixes = ['generated/', 'system/', 'example/']

test('宿主声明的平台页面在允许范围内', () => {
  for (const path of [
    'generated/Resource/index',
    'system/notice/index',
    'example/Dashboard',
    'system/social/client/index.vue'
  ]) {
    assert.equal(validateComponentPath(path, { platformPrefixes }).ok, true, path)
  }
})

test('没有声明平台前缀时平台路径一律拒绝', () => {
  // 内核不内置业务路径清单：宿主没声明就是没授权，不能默认放行。
  const result = validateComponentPath('generated/Resource/index')
  assert.equal(result.ok, false)
  assert.match(result.reason, /未声明/)
})

test('拒绝绝对路径、上跳与协议前缀', () => {
  // 这些都是「试图让宿主加载包外代码」的常见写法。
  assert.equal(validateComponentPath('/etc/passwd', { platformPrefixes }).ok, false)
  assert.equal(validateComponentPath('../../../etc/passwd', { platformPrefixes }).ok, false)
  assert.equal(validateComponentPath('assets/../../secret', { platformPrefixes }).ok, false)
  assert.equal(validateComponentPath('http://evil.example/x', { platformPrefixes }).ok, false)
  assert.equal(validateComponentPath('javascript:alert(1)', { platformPrefixes }).ok, false)
  assert.equal(validateComponentPath('generated/Evil<script>', { platformPrefixes }).ok, false)
  assert.equal(validateComponentPath('', { platformPrefixes }).ok, false)
  assert.equal(validateComponentPath(undefined, { platformPrefixes }).ok, false)
})

test('带 .vue 后缀是合法写法', () => {
  // 壳的解析器两种写法都支持，白名单不能把合法插件误拒。
  assert.equal(validateComponentPath('system/social/client/index.vue', { platformPrefixes }).ok, true)
  assert.equal(validateComponentPath('generated/Foo/index.tsx', { platformPrefixes }).ok, true)
  assert.equal(validateComponentPath('pages/my-view.vue', { ...{ platformPrefixes }, allowPlatform: false }).ok, true)
})

test('不在允许前缀内的路径被拒绝', () => {
  const result = validateComponentPath('some/random/path', { platformPrefixes })
  assert.equal(result.ok, false)
  assert.match(result.reason, /不在允许范围内/)
})

test('第三方上传只允许包内资源，不能引用平台既有页面', () => {
  // 这条是「仅资产」策略的核心：第三方包不能借既有页面路径去触碰平台实现。
  assert.equal(validateComponentPath('pages/my-view', { allowPlatform: false }).ok, true)
  assert.equal(validateComponentPath('pages/my-view', { allowPlatform: false }).source, 'package')

  const blocked = validateComponentPath('generated/Resource/index', {
    platformPrefixes,
    allowPlatform: false
  })
  assert.equal(blocked.ok, false)
  assert.match(blocked.reason, /不能引用平台既有页面/)
})

test('批量校验逐条报出问题', () => {
  const errors = validateComponentPaths(
    ['pages/ok', '/etc/passwd', 'random/path'],
    { allowPlatform: false }
  )

  assert.equal(errors.length, 2)
  assert.ok(errors.some((e) => e.includes('绝对路径')))
  assert.ok(errors.some((e) => e.includes('不在允许范围内')))
})
