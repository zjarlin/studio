import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { readIdentity } from '../scripts/legacy/identity-source.ts'

test('删列前后都保留负编号、详情页权限与空可见性，拒绝悬挂菜单', async () => {
  const source = await openDatabase('sqlite::memory:', { postgresDriver, bunSqliteDriver })
  try {
    await source.query('CREATE TABLE system_users(id INTEGER PRIMARY KEY,tenant_id INTEGER,username TEXT,status INTEGER)')
    await source.query("INSERT INTO system_users VALUES(1,7,'worker',1)")
    await source.query(`CREATE TABLE system_role(id INTEGER PRIMARY KEY,tenant_id INTEGER,code TEXT,name TEXT,
      status INTEGER,data_scope INTEGER,data_scope_dept_ids TEXT)`)
    await source.query(`INSERT INTO system_role VALUES(2,NULL,'common','普通角色',1,2,'[null,9182736455667788991]')`)
    for (const kind of ['dept','post','role']) {
      await source.query(`CREATE TABLE system_user_${kind}(user_id INTEGER,${kind}_id INTEGER)`)
    }
    await source.query('INSERT INTO system_user_role VALUES(1,2)')
    await source.query('CREATE TABLE role_menu_mapping(role_id INTEGER,menu_id INTEGER,PRIMARY KEY(role_id,menu_id))')
    await source.query(`CREATE TABLE system_menu(id INTEGER PRIMARY KEY,permission TEXT,status INTEGER NOT NULL,
      visible INTEGER,always_show INTEGER)`)
    const permission = 'system:user:query\nsystem:user:export'
    const negative = '-9182736455667788991'
    await source.query('INSERT INTO system_menu VALUES(?,?,1,0,NULL),(3,NULL,1,1,NULL),(4,NULL,1,NULL,NULL)',[negative,permission])
    await source.query('INSERT INTO role_menu_mapping SELECT 2,id FROM system_menu')
    const before = await readIdentity(source,'7')
    expect(before.roles[0].menus[0]).toEqual({id:negative,permission,status:1,visible:false})
    await source.query('ALTER TABLE system_menu DROP COLUMN status')
    await source.query('ALTER TABLE system_menu DROP COLUMN always_show')
    const after = await readIdentity(source,'7')
    expect(after.roles[0]).toMatchObject({scopeDepartments:['9182736455667788991'],scopeIncludesNull:true})
    expect(after.roles[0].menus).toEqual([
      {id:negative,permission,status:null,visible:false},
      {id:'3',permission:null,status:null,visible:true},
      {id:'4',permission:null,status:null,visible:null},
    ])
    await source.query('DELETE FROM system_menu WHERE id=4')
    await expect(readIdentity(source,'7')).rejects.toThrow('菜单缺失')
    await source.query('ALTER TABLE system_menu DROP COLUMN visible')
    await expect(readIdentity(source,'7')).rejects.toThrow('缺少 status 和 visible')
  } finally { await source.close() }
})
