/**
 * `iot_observed_event.rule_dispatched_at` 的条件写回。
 *
 * 实时总线派发与重启补扫必须使用同一口径：只有该事件的所有当前相关版本都成功
 * 执行、没有失败也没有被其它实例持租约延后时，才把事件标成已派发。标记与
 * 「不存在未完成版本」写在同一条 UPDATE 里，避免一个实例用自己的旧快照在另一个
 * 实例刚释放失败版本之后抢先收口。多实例重复写回时后到者是无害的 no-op。
 *
 * 事件编号来自数据库 BIGINT / SQLite INTEGER，全程按十进制文本绑定。
 */
import type { Db } from '@zjarlin/tgm-ext/backend'

/** 两条派发入口按行条件写回，重复标记不改首次完成时间。 */
export async function markObservedEventDispatched(
  db: Pick<Db, 'connection' | 'client'>,
  eventId: string,
): Promise<void> {
  if (!/^\d+$/.test(eventId)) throw new Error(`事件编号不是十进制文本：${eventId}`)
  const isSqlite = db.connection().dialect === 'sqlite'
  const statement = isSqlite
    ? 'UPDATE iot_observed_event SET rule_dispatched_at = ? WHERE CAST(id AS TEXT) = ? AND rule_dispatched_at IS NULL '
      + "AND NOT EXISTS (SELECT 1 FROM iot_rule_event_consume c WHERE c.observed_event_id = iot_observed_event.id AND c.state <> 'COMPLETED')"
    : 'UPDATE iot_observed_event SET rule_dispatched_at = $1 WHERE id = $2::bigint AND rule_dispatched_at IS NULL '
      + "AND NOT EXISTS (SELECT 1 FROM iot_rule_event_consume c WHERE c.observed_event_id = iot_observed_event.id AND c.state <> 'COMPLETED')"
  const timestamp = isSqlite ? Date.now() : new Date().toISOString()
  await db.client().rawSql(statement, [timestamp, eventId])
}
