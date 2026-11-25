import { insertMenu, openSqlite } from '../tests/support/database.ts'
import { query } from '../tests/support/grm.ts'
import { MenuReadService } from '../backend/index.ts'

const handle = await openSqlite()
const db = handle.db
await query(db, `CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
)`)
await insertMenu(db, { id: 1, name: '设备', type: 1, sort: 1, status: 1 })
const raw = await query(db, 'SELECT id, name, component, path, visible, keep_alive, always_show, parent_id FROM system_menu')
console.log('raw', raw.rows)
const read = new MenuReadService(db)
const [view] = await read.findList({ name: null, status: null })
console.log('view', view)
await handle.dispose()
