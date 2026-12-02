import assert from 'node:assert/strict'
import test from 'node:test'
import { entryTargetOf, MOBILE_HOME_PATH } from '../../frontend/shell/entry-target.mjs'

const target = (isMobile, homePath, canOpenMobileHome) =>
  entryTargetOf({ isMobile, homePath, canOpenMobileHome })

test('宽屏落授权菜单的首页', () => {
  assert.equal(target(false, '/home', true), '/home')
})

test('窄屏优先移动首页：桌面首页在手机上只是抽屉里的一屏', () => {
  assert.equal(target(true, '/home', true), MOBILE_HOME_PATH)
})

test('窄屏但没有移动首页时退回授权首页，不把人送进不存在的地址', () => {
  assert.equal(target(true, '/home', false), '/home')
})

test('没有首页（空串 / 根路径）退到个人中心，不会 replace 到入口门自己', () => {
  assert.equal(target(false, null, false), '/user/profile')
  assert.equal(target(false, '/', false), '/user/profile')
  assert.equal(target(true, '', false), '/user/profile')
})

test('移动首页路径可覆盖：宿主换命名空间时不用改这个函数', () => {
  const custom = entryTargetOf({
    isMobile: true,
    homePath: '/home',
    canOpenMobileHome: true,
    mobileHomePath: '/phone'
  })
  assert.equal(custom, '/phone')
})
