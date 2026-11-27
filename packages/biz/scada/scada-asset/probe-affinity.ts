import { openScadaSqlite } from './tests/support/database.ts'

const handle = await openScadaSqlite()
const { db } = handle
try {
  await db.connection().query('DELETE FROM iot_scada_asset_change')
  for (const [id, assetId] of [
    ['681511170000000501', '681511170000000061'],
    ['681511170000000502', '681511170000000062'],
    ['681511170000000503', '681511170000000061'],
  ] as const) {
    await db.connection().query(
      `INSERT INTO iot_scada_asset_change
         (id,asset_id,tenant_id,code,name,kind,action,revision,operator_id,changed_at,digest,content_bytes,content_snapshot)
       VALUES (?,?,2002,'nh3n','nh3n','VARIABLE','UPDATE',3,7,CURRENT_TIMESTAMP,'d',10,'{}')`,
      [id, assetId],
    )
  }
  const target = '681511170000000061'
  const raw = await db.connection().query<{ n: number }>(
    `SELECT count(*) AS n FROM iot_scada_asset_change WHERE asset_id = ?`, [target])
  console.log('裸 asset_id = ?（文本参数）→', raw.rows[0])
  const cast = await db.connection().query<{ n: number }>(
    `SELECT count(*) AS n FROM iot_scada_asset_change WHERE CAST(asset_id AS TEXT) = ?`, [target])
  console.log('CAST(asset_id AS TEXT) = ? →', cast.rows[0])
  const nullGuard = await db.connection().query<{ n: number }>(
    `SELECT count(*) AS n FROM iot_scada_asset_change WHERE (CAST(? AS BIGINT) IS NULL OR asset_id = ?)`,
    [null, target])
  console.log('CAST(? AS BIGINT) IS NULL OR asset_id=? →', nullGuard.rows[0])
  const nullGuardAll = await db.connection().query<{ n: number }>(
    `SELECT count(*) AS n FROM iot_scada_asset_change WHERE (CAST(? AS BIGINT) IS NULL OR asset_id = ?)`,
    [null, null])
  console.log('两边都 null →', nullGuardAll.rows[0])
} catch (error) {
  console.error('boom', error)
} finally {
  await handle.dispose()
}
