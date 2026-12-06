import { afterEach, expect, test } from 'bun:test'
import { ScadaAssetRepository } from '../backend/index.ts'
import { openScadaSqlite, query, type ScadaDatabase } from './support/database.ts'

const opened: ScadaDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) await opened.pop()?.dispose()
})

test('deviceIdsOf 保留 19 位设备编号（裸 SQL 也必须 cast bigint）', async () => {
  const handle = await openScadaSqlite()
  opened.push(handle)
  const deviceId = '681511170000000061'
  await query(handle.db, 'INSERT INTO iot_device (id, deleted) VALUES (?, ?)', [deviceId, 0])
  await query(
    handle.db,
    `INSERT INTO iot_node (id, kind, source_type, source_id, tenant_id, archived)
     VALUES (?, 'DEVICE', 'iot_device', ?, ?, ?)`,
    ['681511170000000062', deviceId, '2002', 0],
  )

  const repository = new ScadaAssetRepository(handle.db)
  const ids = await repository.transact((session) => repository.deviceIdsOf(session, '2002'))

  expect(ids).toEqual(new Set([deviceId]))
})
