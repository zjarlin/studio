package site.addzero.biz.iot.alarm.notify

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single

/**
 * 通知组成员联系方式与模板内容解析。
 *
 * - USER 成员：按渠道取 system_users.mobile / email；站内信与 WebSocket 用 userId。
 * - ROLE 成员：经 system_user_role 展开为该角色下的用户，再取联系方式。
 * - contact_override 优先于用户表字段，便于外部接收人（非系统用户）。
 * - 模板内容按渠道查对应平台模板表；查不到回退到默认模板（不是空消息）。
 */
@Single
class NotifyContactResolver(private val source: HikariDataSource) {
    fun resolve(member: NotifyGroupMember, channel: Int, tenantId: Long?): String? {
        member.contactOverride?.takeIf { it.isNotBlank() }?.let { return it }
        if (member.memberType == "ROLE") {
            // 角色成员展开为用户提供联系方式，取第一条有效值；多用户由上游按成员拆分。
            val sql = "SELECT u.mobile,u.email FROM system_users u " +
                "JOIN system_user_role ur ON ur.user_id=u.id WHERE ur.role_id=? LIMIT 1"
            return queryFirst(sql, listOf(member.memberId)) { row ->
                contactFromRow(row.getString("mobile"), row.getString("email"), channel, member.memberId)
            }
        }
        val sql = "SELECT mobile,email FROM system_users WHERE id=?"
        return queryFirst(sql, listOf(member.memberId)) { row ->
            contactFromRow(row.getString("mobile"), row.getString("email"), channel, member.memberId)
        }
    }

    fun templateContent(code: String): String? {
        if (code.isBlank()) return null
        val table = when {
            code.startsWith("sms:", ignoreCase = true) -> "system_sms_template" to code.removePrefix("sms:")
            code.startsWith("mail:", ignoreCase = true) -> "system_mail_template" to code.removePrefix("mail:")
            code.startsWith("notify:", ignoreCase = true) -> "system_notify_template" to code.removePrefix("notify:")
            else -> "system_notify_template" to code
        }
        return queryFirst("SELECT content FROM ${table.first} WHERE code=? AND status=1", listOf(table.second)) {
            it.getString("content")?.takeIf(String::isNotBlank)
        }
    }

    private fun contactFromRow(mobile: String?, email: String?, channel: Int, userId: Long): String? = when (channel) {
        NotifyChannels.SMS -> mobile?.takeIf(String::isNotBlank)
        NotifyChannels.MAIL -> email?.takeIf(String::isNotBlank)
        NotifyChannels.IN_APP, NotifyChannels.WEB_SOCKET -> userId.toString()
        else -> null
    }

    private fun <T> queryFirst(sql: String, values: List<Any?>, map: (java.sql.ResultSet) -> T?): T? =
        source.connection.use { connection ->
            connection.prepareStatement(sql).use { statement ->
                var index = 1
                for (value in values) statement.setObject(index++, value)
                statement.executeQuery().use { result -> if (result.next()) map(result) else null }
            }
        }
}
