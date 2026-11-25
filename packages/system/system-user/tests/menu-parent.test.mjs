import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  ROOT_PARENT_ID,
  isExternalPath,
  menuPathError,
  resolveParentId
} from '../frontend/views/system/menu/menu-parent.mjs'

test('根节点的 null / undefined 一律归一成 0', () => {
  assert.equal(ROOT_PARENT_ID, 0)
  assert.equal(resolveParentId(null), 0)
  assert.equal(resolveParentId(undefined), 0)
  assert.equal(resolveParentId(0), 0)
  assert.equal(resolveParentId(5029), 5029)
})

test('根视图 path 以 / 开头可以通过（parent_id NULL 的缺陷回归）', () => {
  // 恢复库 id=5029「告警记录」的 parent_id 是 NULL，读接口返回 parentId: null。
  // 修复前这里返回「路径不能以 / 开头」，改名也保存不了。
  assert.equal(menuPathError({ type: 2, path: '/iot/alert/record', parentId: null }), null)
  assert.equal(menuPathError({ type: 2, path: '/iot/alert/record', parentId: undefined }), null)
  assert.equal(menuPathError({ type: 1, path: '/system', parentId: 0 }), null)
})

test('根视图 path 不以 / 开头仍然报错', () => {
  assert.equal(menuPathError({ type: 2, path: 'iot/alert', parentId: 0 }), '路径必须以 / 开头')
  assert.equal(menuPathError({ type: 2, path: '', parentId: null }), '路径必须以 / 开头')
})

test('子视图不允许以 / 开头', () => {
  assert.equal(menuPathError({ type: 2, path: '/iot/alert', parentId: 5029 }), '路径不能以 / 开头')
  assert.equal(menuPathError({ type: 2, path: 'alert', parentId: 5029 }), null)
})

test('外部链接与按钮跳过路径校验', () => {
  assert.equal(menuPathError({ type: 2, path: 'https://example.com', parentId: 5029 }), null)
  assert.equal(menuPathError({ type: 2, path: 'mailto:a@b.c', parentId: 0 }), null)
  assert.equal(menuPathError({ type: 3, path: '/whatever', parentId: 5029 }), null)
  assert.equal(menuPathError({ type: null, path: '/whatever', parentId: null }), null)
})

test('isExternalPath 只认协议前缀', () => {
  assert.equal(isExternalPath('https://a'), true)
  assert.equal(isExternalPath('http://a'), true)
  assert.equal(isExternalPath('mailto:a@b'), true)
  assert.equal(isExternalPath('tel:10086'), true)
  assert.equal(isExternalPath('/iot/alert'), false)
  assert.equal(isExternalPath('iot/alert'), false)
  assert.equal(isExternalPath(null), false)
})
