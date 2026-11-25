import { openSqlite } from '../tests/support/database.ts'
import { query } from '../tests/support/grm.ts'

const handle = await openSqlite()
const db = handle.db
await query(db, `INSERT INTO system_menu (id, create_time, update_time, name, permission, type, sort, parent_id, path, icon, component, component_name, status, visible, keep_alive, always_show)
  VALUES (1, '2026-01-01 00:00:00', '2026-01-02 00:00:00', '设备', NULL, 1, 1, NULL, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL)`)
const rows = await query(db, 'select id, update_time, permission, visible, keep_alive, always_show, parent_id from system_menu')
console.log(JSON.stringify(rows.rows, (k, v) => (v === undefined ? '__undef__' : v)))
for (const [k, v] of Object.entries(rows.rows[0]!)) {
  console.log(k, typeof v, v === null ? 'null' : JSON.stringify(v))
}
await handle.dispose()
