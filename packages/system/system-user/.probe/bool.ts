import { openSqlite } from '../tests/support/database.ts'
import { query } from '../tests/support/grm.ts'

const handle = await openSqlite()
const db = handle.db
await query(db, `INSERT INTO system_menu (id, create_time, name, type, sort, status, visible, keep_alive, always_show)
  VALUES (1, '2026-01-01 00:00:00', 'a', 1, 1, 1, NULL, NULL, NULL)`)
await query(db, `INSERT INTO system_menu (id, create_time, name, type, sort, status, visible, keep_alive, always_show)
  VALUES (2, '2026-01-01 00:00:00', 'b', 1, 1, 1, 0, 0, 0)`)
await query(db, `INSERT INTO system_menu (id, create_time, name, type, sort, status, visible, keep_alive, always_show)
  VALUES (3, '2026-01-01 00:00:00', 'c', 1, 1, 1, 1, 1, 1)`)
const raw = await query(db, 'select id, visible from system_menu order by id')
console.log('raw', JSON.stringify(raw.rows))
const rows = await db.queries<{ id: unknown; visible: unknown }>('SystemMenu', ['id', 'visible']).list({ orders: [{ property: 'id', direction: 'asc' }] })
console.log('port', JSON.stringify(rows))
await handle.dispose()
