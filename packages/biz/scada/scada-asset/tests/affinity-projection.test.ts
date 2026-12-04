import { expect, test } from 'bun:test'
import { openScadaSqlite, query } from './support/database.ts'

test('sql.js 的 bigint 参数比较保持列亲和与空值守卫语义', async () => {
  const handle = await openScadaSqlite()
  try {
    for (const [id, assetId] of [
      ['681511170000000501', '681511170000000061'],
      ['681511170000000502', '681511170000000062'],
      ['681511170000000503', '681511170000000061'],
    ] as const) {
      await query(
        handle.db,
        `INSERT INTO iot_scada_asset_change
           (id,asset_id,tenant_id,code,name,kind,action,revision,operator_id,changed_at,digest,content_bytes,content_snapshot)
         VALUES (?, ?, 2002, 'nh3n', 'nh3n', 'VARIABLE', 'UPDATE', 3, 7, CURRENT_TIMESTAMP, 'd', 10, '{}')`,
        [id, assetId],
      )
    }

    const target = '681511170000000061'
    const raw = await query<{ n: number }>(
      handle.db,
      'SELECT count(*) AS n FROM iot_scada_asset_change WHERE asset_id = ?',
      [target],
    )
    const cast = await query<{ n: number }>(
      handle.db,
      'SELECT count(*) AS n FROM iot_scada_asset_change WHERE CAST(asset_id AS TEXT) = ?',
      [target],
    )
    const nullGuard = await query<{ n: number }>(
      handle.db,
      'SELECT count(*) AS n FROM iot_scada_asset_change WHERE (CAST(? AS BIGINT) IS NULL OR asset_id = ?)',
      [null, target],
    )
    const nullGuardAll = await query<{ n: number }>(
      handle.db,
      'SELECT count(*) AS n FROM iot_scada_asset_change WHERE (CAST(? AS BIGINT) IS NULL OR asset_id = ?)',
      [null, null],
    )

    expect(raw.rows[0]?.n).toBe(2)
    expect(cast.rows[0]?.n).toBe(2)
    expect(nullGuard.rows[0]?.n).toBe(3)
    expect(nullGuardAll.rows[0]?.n).toBe(3)
  } finally {
    await handle.dispose()
  }
})
