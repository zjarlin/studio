import { expect, test } from 'bun:test'
import { directoryIconFor } from '../../frontend/plugins/layout/menuIcons.ts'

test('目录名有稳定图标，未登记目录回落到图层', () => {
  for (const [name, icon] of [['组织权限', 'users'], ['日志管理', 'document'], ['系统管理', 'set-up']]) {
    expect(directoryIconFor(name)).toBe(icon)
  }
  expect(directoryIconFor('未知目录')).toBe('collection')
  expect(directoryIconFor()).toBeUndefined()
})
