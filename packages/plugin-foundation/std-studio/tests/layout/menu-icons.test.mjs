import { expect, test } from 'bun:test'
import {
  Cpu, Document, House, OfficeBuilding, Tickets, User, UserFilled,
} from '@element-plus/icons-vue'
import { directoryIconFor, iconFor } from '../../frontend/plugins/layout/menuIcons.ts'

test('低代码菜单的 ep: 图标与短名都能解析成 Element Plus 组件', () => {
  expect(iconFor('ep:office-building')).toBe(OfficeBuilding)
  expect(iconFor('ep:user-filled')).toBe(UserFilled)
  expect(iconFor('ep:tickets')).toBe(Tickets)
  expect(iconFor('ep:house')).toBe(House)
  expect(iconFor('user')).toBe(User)
  expect(iconFor('page')).toBe(Document)
})

test('未知图标回落到 CPU，空值不渲染', () => {
  expect(iconFor('ep:not-exist')).toBe(Cpu)
  expect(iconFor()).toBeUndefined()
})

test('目录名有稳定图标，未知目录回落到图层', () => {
  expect(directoryIconFor('RBAC')).toBe('user')
  expect(directoryIconFor('日志管理')).toBe('document')
  expect(directoryIconFor('未知目录')).toBe('layers')
  expect(directoryIconFor()).toBeUndefined()
})
