import { openSqlite } from '../tests/support/database.ts'
import { query } from '../tests/support/grm.ts'

const handle = await openSqlite()
const db = handle.db
await query(db, `INSERT INTO system_menu (id, create_time, update_time, name, permission, type, sort, parent_id, path, icon, component, component_name, status, visible, keep_alive, always_show)
  VALUES (1, '2026-01-01 00:00:00', '2026-01-02 00:00:00', '设备', NULL, 1, 1, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL)`)
const props = ['id','createTime','updateTime','name','permission','type','sort','parentId','path','icon','component','componentName','status','visible','keepAlive','alwaysShow']
const rows = await db.queries('SystemMenu', props).list()
console.log(rows.rows?.[0] ?? rows)
const r = rows[0] as Record<string, unknown>
for (const [k, v] of Object.entries(r)) console.log(k, typeof v, v === null ? 'null' : JSON.stringify(v))
await handle.dispose()
