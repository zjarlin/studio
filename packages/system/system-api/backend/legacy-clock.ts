/**
 * 旧协议写侧的**墙钟时间戳**。
 *
 * 三个包（岗位 / 部门 / 租户）的写侧都要往 `create_time` / `update_time` 里写
 * 「现在」，而这三个字面量的每一处细节都是实测出来的，不是随手 `toISOString()`：
 *
 * 1. **UTC 墙钟**（`nowUtcText`），不是本地墙钟。这一条在 2026-11-30 的第二十九轮
 *    之后被改正了 —— 早先这里写的是「本地墙钟」，理由是「写 UTC 会让今天建的租户
 *    显示成昨天」。那个理由的前提是「读侧用 UTC getter」，而读侧实际用的是**本地**
 *    getter（`dateTimeText`），两者恰好对称：一个进程的本地偏移在「格式化」与
 *    「解析」里各出现一次、方向相反，所以读回来的永远是库里那串原文。
 *
 *    真正的判据是**与 JVM 逐字对拍**：JVM 容器是 `Etc/UTC`，它写库的是 UTC 墙钟
 *    （实测 `真实 UTC 15:22:25` → `create_time = 2026-11-30 15:22:25.498591`）。
 *    本仓在 CST 开发机上按本地写，同一秒的两行差 8 小时。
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
export { nowUtcText as currentTimestamp } from '@zjarlin/date-kit/shared'
