import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { Views } from '../backend/system/views.ts'

test('视图覆盖与角色视图权限持久化', async () => {
  const db = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    const views = new Views(db)
    await views.init()
    expect(await views.list()).toEqual([])
    await views.save({ viewId: 'lc_system_role', name: '角色', icon: 'user', sort: 3, hidden: false, permission: 'system:role:read' })
    expect(await views.list()).toEqual([{ viewId: 'lc_system_role', name: '角色', icon: 'user', sort: 3, hidden: false, permission: 'system:role:read' }])
    await views.save({ viewId: 'lc_system_role', name: '角色管理', icon: null, sort: 5, hidden: true, permission: null })
    expect(await views.list()).toEqual([{ viewId: 'lc_system_role', name: '角色管理', icon: null, sort: 5, hidden: true, permission: null }])
    expect(await views.remove('lc_system_role')).toBe(true)
    expect(await views.remove('lc_system_role')).toBe(false)
    expect(await views.list()).toEqual([])
    expect(await views.roleViews('operator')).toBeNull()
    await views.saveRoleViews({ role: 'operator', views: ['scada', 'system/views'] })
    expect(await views.roleViews('operator')).toEqual(['scada', 'system/views'])
    await expect(views.saveRoleViews({ role: 'admin', views: ['scada'] })).rejects.toMatchObject({ status: 400 })
    await expect(views.save({ viewId: 'bad id', name: 'x' })).rejects.toMatchObject({ status: 400 })
    await expect(views.remove('bad id')).rejects.toMatchObject({ status: 400 })
  } finally { await db.close() }
})
