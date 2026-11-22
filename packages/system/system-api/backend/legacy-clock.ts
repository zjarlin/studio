/**
 * 旧协议写侧的**墙钟时间戳**。
 *
 * 三个包（岗位 / 部门 / 租户）的写侧都要往 `create_time` / `update_time` 里写
 * 「现在」，而这三个字面量的每一处细节都是实测出来的，不是随手 `toISOString()`：
 *
 * 1. **本地墙钟，不是 UTC**。`toISOString()` 在东八区会整体偏 8 小时；列在两种
 *    方言里都是无时区时间（PostgreSQL `timestamp without time zone`、sql.js `TEXT`），
 *    写 UTC 会让「今天建的租户显示成昨天」。
 * 2. **不传 `Date` 对象**。`pg` 把 `Date` 按本地时区解释后序列化，`timestamp`
 *    列再按本地时区解析 —— 一次穿越两种解释，夏令时地区会漂一小时。文本是唯一
 *    在两种方言上都稳定的形态。
 * 3. **截到秒**。Kotlin 那边写库的是 `LocalDateTime.now()`（带微秒），但平台的
 *    Jackson 格式化器默认不带小数，响应里永远只有秒；TS 侧直接写秒，
 *   读回来的字节与 JVM 完全相同（`dateTimeText()` 也只保留秒）。
 *
 * 182 实测（`/system/tenant/create` 与 `/system/post/create` 同一结论）：
 * 响应里的 `createTime` 与 `updateTime` 逐字相等、形如 `2026-11-22 13:33:09`。
 */
export function currentTimestamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    + ` ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
