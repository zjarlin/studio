import assert from 'node:assert/strict'
import test from 'node:test'
import { entryTargetOf } from '../../frontend/shell/entry-target.mjs'

const target = (isMobile, homePath, mobileHomePath) =>
  entryTargetOf({ isMobile, homePath, mobileHomePath })

test('宽屏落授权菜单的首页', () => {
  assert.equal(target(false, '/home', '/mobile/home'), '/home')
})

test('窄屏优先移动首页：桌面首页在手机上只是抽屉里的一屏', () => {
  assert.equal(target(true, '/home', '/mobile/home'), '/mobile/home')
})

test('窄屏但没有移动首页时退回授权首页，不把人送进不存在的地址', () => {
  assert.equal(target(true, '/home', undefined), '/home')
  assert.equal(target(true, '/home', ''), '/home')
})

test('没有首页（空串 / 根路径）退到个人中心，不会 replace 到入口门自己', () => {
  assert.equal(target(false, null, undefined), '/user/profile')
  assert.equal(target(false, '/', undefined), '/user/profile')
  assert.equal(target(true, '', undefined), '/user/profile')
})

test('移动首页地址不写死：由调用方按路由名解析后传入', () => {
  assert.equal(target(true, '/home', '/yi-dong-duan/home'), '/yi-dong-duan/home')
  assert.equal(target(true, '/home', '/m/home'), '/m/home')
})
