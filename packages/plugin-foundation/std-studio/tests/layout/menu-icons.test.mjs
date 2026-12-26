import { expect, test } from 'bun:test'
import { directoryIconFor, iconFor } from '../../frontend/plugins/layout/menuIcons.ts'

test('低代码菜单的 ep: 图标与短名都解析为稳定图标名', () => {
  expect(iconFor('ep:office-building')).toBe('ep:office-building')
  expect(iconFor('ep:user-filled')).toBe('ep:user-filled')
  expect(iconFor('ep:tickets')).toBe('ep:tickets')
  expect(iconFor('ep:house')).toBe('ep:house')
  expect(iconFor('user')).toBe('ep:user')
  expect(iconFor('page')).toBe('ep:document')
})

test('未知图标回落到 CPU，空值不渲染', () => {
  expect(iconFor('ep:not-exist')).toBe('ep:cpu')
  expect(iconFor()).toBeUndefined()
})

test('目录名有稳定图标，未知目录回落到图层', () => {
  expect(directoryIconFor('RBAC')).toBe('user')
  expect(directoryIconFor('日志管理')).toBe('document')
  expect(directoryIconFor('平台配置')).toBe('set-up')
  expect(directoryIconFor('未知目录')).toBe('layers')
  expect(directoryIconFor()).toBeUndefined()
})
