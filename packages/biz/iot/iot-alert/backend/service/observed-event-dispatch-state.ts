/**
 * `iot_observed_event.rule_dispatched_at` 的条件写回。
 *
 * 实时总线派发与重启补扫必须使用同一口径：只有该事件的所有当前相关版本都成功
 * 执行、没有失败也没有被其它实例持租约延后时，才把事件标成已派发。标记采用
 * `IS NULL` 条件更新，多实例重复写回时后到者是无害的 no-op。
 *
 * 事件编号来自数据库 BIGINT / SQLite INTEGER，全程按十进制文本绑定。
 */
import type { Db } from '@zjarlin/grm-db/backend'

export type ObservedEventDispatchStateDb = Pick<Db, 'dialect' | 'query'>

/** 条件写回；返回 false 只表示其它实例已完成或事件行已被清理。 */
export async function markObservedEventDispatched(
  db: ObservedEventDispatchStateDb,
  eventId: string,
): Promise<boolean> {
  if (!/^\d+$/.test(eventId)) {
    throw new Error(`事件编号不是十进制文本：${eventId}`)
  }
  const isSqlite = db.dialect() === 'sqlite'
  const statement = isSqlite
    ? 'UPDATE iot_observed_event SET rule_dispatched_at = ? WHERE CAST(id AS TEXT) = ? AND rule_dispatched_at IS NULL'
    : 'UPDATE iot_observed_event SET rule_dispatched_at = $1 WHERE id = $2::bigint AND rule_dispatched_at IS NULL'
  const timestamp = isSqlite ? Date.now() : new Date().toISOString()
  const result = await db.query(statement, [timestamp, eventId])
  return result.rowCount > 0
}
