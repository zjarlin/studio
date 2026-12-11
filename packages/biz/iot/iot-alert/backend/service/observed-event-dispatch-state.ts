import type { Db } from '@zjarlin/tgm-ext/backend'

/** 两条派发入口按行条件写回，重复标记不改首次完成时间。 */
export async function markObservedEventDispatched(
  db: Pick<Db, 'connection' | 'client'>,
  eventId: string,
): Promise<void> {
  if (!/^\d+$/.test(eventId)) throw new Error(`事件编号不是十进制文本：${eventId}`)
  const isSqlite = db.connection().dialect === 'sqlite'
  const statement = isSqlite
    ? 'UPDATE iot_observed_event SET rule_dispatched_at = ? WHERE CAST(id AS TEXT) = ? AND rule_dispatched_at IS NULL'
    : 'UPDATE iot_observed_event SET rule_dispatched_at = $1 WHERE id = $2::bigint AND rule_dispatched_at IS NULL'
  const timestamp = isSqlite ? Date.now() : new Date().toISOString()
  await db.client().rawSql(statement, [timestamp, eventId])
}
